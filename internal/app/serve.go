package app

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/sync/errgroup"

	"freightflow/internal/analytics"
	"freightflow/internal/api"
	"freightflow/internal/identity"
	"freightflow/internal/platform/events"
	"freightflow/internal/platform/httpx"
	"freightflow/internal/platform/secret"
	"freightflow/internal/platform/session"
	"freightflow/internal/regulation"
	"freightflow/internal/routing"
	"freightflow/internal/search"
	"freightflow/internal/territory"
	"freightflow/internal/tiles"
	"freightflow/internal/views"
	"freightflow/internal/web"
)

func runServe(ctx context.Context, env *Env, args []string) error {
	cfg := env.Config
	fs := flag.NewFlagSet("serve", flag.ContinueOnError)
	fs.SetOutput(env.Stderr)
	// В разработке задачи исполняются в том же процессе; в рабочем режиме — отдельным worker.
	withWorker := fs.Bool("worker", cfg.IsDev(), "исполнять фоновые задачи в этом процессе")
	if err := fs.Parse(args); err != nil {
		return ErrUsage
	}

	rt, err := startRuntime(ctx, env, "app")
	if err != nil {
		return err
	}
	defer rt.close(ctx)
	pool := rt.pool

	mods, err := newModules(ctx, env, rt)
	if err != nil {
		return err
	}
	ids := mods.identity
	sessions := session.New(pool, !cfg.IsDev())
	mailer := mods.mailer

	tileLog := env.Log.With("component", "tiles")
	layers := tiles.NewService(pool, mods.ingest, tileLog)
	bm := tiles.NewBasemap(cfg.DataDir, tileLog)
	defer bm.Close()
	auth := tiles.NewAuth(ids, sessions)
	mapHandler := tiles.New(tiles.Deps{Basemap: bm, Data: layers, Auth: auth, Log: tileLog})

	routingClient := routing.NewClient(cfg.ValhallaURL)
	areas := territory.New(pool, mods.facilities)
	apiHandler, err := api.New(api.Deps{
		Identity: ids, Ingest: mods.ingest, Layers: layers, Regulation: regulation.New(pool),
		Routing: routing.NewService(pool, routingClient), Facilities: mods.facilities, Reports: mods.reports, Views: views.New(pool), Territories: areas, Search: search.New(pool, mods.facilities), Analytics: analytics.New(pool), Scenarios: mods.scenarios, Alerts: mods.alerts, Notify: mods.notify, Sessions: sessions, Mailer: mailer, MailConfigured: cfg.SMTP.Host != "" && (cfg.IsDev() || cfg.SMTP.Host != "localhost"),
		BaseURL: cfg.BaseURL, Log: env.Log, Meters: rt.tel.Meters, Tracers: rt.tel.Tracers,
		RequireAdminTOTP: !cfg.IsDev(),
	})
	if err != nil {
		return err
	}
	webHandler, err := web.New(web.Deps{
		Identity: ids, Sessions: sessions, Mailer: mailer, BaseURL: cfg.BaseURL, Dev: cfg.IsDev(), DevVite: cfg.DevViteURL, Log: env.Log,
		Help: web.NewHelpData(analytics.New(pool), mods.ingest), Version: Version,
		RequireAdminTOTP: !cfg.IsDev(),
	})
	if err != nil {
		return err
	}

	mux := http.NewServeMux()
	personalAPI := &personal{pdfCDP: cfg.PDFCDPURL, areas: areas, pool: pool, sessions: sessions, ids: ids, mailer: mailer, configured: cfg.SMTP.Host != "" && (cfg.IsDev() || cfg.SMTP.Host != "localhost"), dev: cfg.IsDev()}
	mux.Handle("GET /api/modeling/network", personalAPI.flowNetwork())
	mux.Handle("GET /api/research", personalAPI)
	mux.Handle("GET /api/dispatch-hooks", personalAPI)
	mux.Handle("POST /api/dispatch-hooks", personalAPI)
	mux.Handle("GET /api/studies", personalAPI)
	mux.Handle("POST /api/studies", personalAPI)
	mux.HandleFunc("GET /published/{key}", personalAPI.publicStudy)
	mux.Handle("GET /api/registry/{section}", personalAPI)
	mux.Handle("POST /api/registry/watch/{id}", personalAPI)
	mux.Handle("POST /api/registry/gates/{id}", personalAPI)
	mux.Handle("POST /api/address-check", personalAPI)
	mux.Handle("POST /api/research", personalAPI)
	mux.Handle("POST /api/me/test-email", personalAPI)
	mountWorkspaces(mux, pool, ids, sessions, !cfg.IsDev(), mods.reports)
	mountFleet(mux, pool, ids, sessions, !cfg.IsDev(), routing.NewService(pool, routingClient), mods.notify.FleetChanged)
	panel := &systemPanel{pool: pool, ids: ids, sessions: sessions, jobs: mods.inserter, routing: routingClient, dev: cfg.IsDev(), start: time.Now()}
	panel.journal = panel.history(cfg.DataDir)
	panel.initControls(mailer, cfg.SMTP.Host != "" && (cfg.IsDev() || cfg.SMTP.Host != "localhost"))
	mux.Handle("GET /api/system/notice", panel)
	mux.Handle("GET /admin/system/status", panel)
	mux.Handle("POST /admin/system/status", panel)
	mux.Handle("GET /healthz", healthz())
	mux.Handle("GET /readyz", readyz(pool, routingClient))
	specJSON, err := api.SpecJSON()
	if err != nil {
		return err
	}
	mux.Handle("GET /api/v1/openapi.json", specJSON)
	mux.Handle("GET /api/v1/events", api.Events(rt.bus, events.Journal{Pool: pool}, auth, env.Log.With("component", "events")))
	mux.Handle("/api/v1/", apiHandler)
	mountWebRoutes(mux, webHandler, mapHandler)

	proxies, err := httpx.ParsePrefixes(cfg.TrustedProxies)
	if err != nil {
		return fmt.Errorf("FF_TRUSTED_PROXIES: %w", err)
	}
	crossOrigin, err := httpx.CrossOrigin()
	if err != nil {
		return err
	}
	observe, err := httpx.Observe(rt.tel.Meters, rt.tel.Tracers, &panel.traffic)
	if err != nil {
		return err
	}
	handler := httpx.Chain(httpx.Routes(mux),
		httpx.WithRequestID(),
		observe,
		httpx.Recover(env.Log),
		httpx.AccessLog(env.Log, func(ctx context.Context, status int, elapsed time.Duration) {
			if ctx.Err() != nil {
				return
			}
			actx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
			defer cancel()
			// Только шаблон пути, без адресов, параметров и заголовков запроса.
			_ = ids.Audit(actx, nil, identity.AuditEntry{Action: "http.failed", EntityType: "request", EntityID: httpx.RequestID(ctx), Details: map[string]any{"route": httpx.Route(ctx), "version": Version, "module": httpx.RequestModule(ctx), "code": status, "durationMs": elapsed.Milliseconds()}}, identity.RequestMeta{})
		}),
		httpx.SecurityHeaders(!cfg.IsDev()),
		crossOrigin,
		httpx.WithClient(proxies...),
		sessions.LoadAndSave,
	)

	g, gctx := errgroup.WithContext(ctx)
	g.Go(func() error { return panel.monitor(gctx) })
	g.Go(func() error { return httpx.Serve(gctx, env.Log, "app", cfg.HTTPAddr, handler) })
	g.Go(func() error { return rt.serveMetrics(gctx, env, cfg.MetricsAddr) })
	g.Go(func() error { return events.Listen(gctx, pool, rt.bus, env.Log) })
	g.Go(func() error { return layers.Watch(gctx, rt.bus) })
	if *withWorker {
		g.Go(func() error { return rt.runWorkers(gctx, env, mods.registry(env, pool)) })
		g.Go(func() error { return events.RunConsumers(gctx, pool, rt.bus, env.Log, mods.consumers()...) })
		g.Go(func() error { return mods.notify.PollTelegram(gctx) })
	}
	return g.Wait()
}

// newIdentity создаёт сервис доступа и синхронизирует встроенные роли.
func newIdentity(ctx context.Context, env *Env, pool *pgxpool.Pool) (*identity.Service, error) {
	if env.Config.EncryptionKey == "" {
		return nil, errors.New("FF_ENCRYPTION_KEY is required (openssl rand -hex 32)")
	}
	box, err := secret.NewBox(env.Config.EncryptionKey)
	if err != nil {
		return nil, err
	}
	ids := identity.NewService(pool, box)
	if err := ids.SyncBuiltinRoles(ctx); err != nil {
		return nil, err
	}
	return ids, nil
}

func healthz() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte("ok"))
	})
}

type readiness struct {
	Status string            `json:"status"`
	Checks map[string]string `json:"checks"`
}

// readyz проверяет зависимости, без которых сервер не может обслуживать запросы (база), и
// службу маршрутизации: без неё работают все разделы, кроме маршрутов, поэтому её отказ —
// «degraded» с кодом 200; при готовности указывается время сборки графа.
func readyz(pool *pgxpool.Pool, rc *routing.Client) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// У каждой проверки свой срок: занятая расчётами служба маршрутизации отвечает медленно
		// и не должна делать базу «недоступной».
		check := func(parent context.Context, d time.Duration, f func(context.Context) error) <-chan error {
			ch := make(chan error, 1)
			go func() {
				ctx, cancel := context.WithTimeout(parent, d)
				defer cancel()
				ch <- f(ctx)
			}()
			return ch
		}
		var st routing.Status
		routingErr := check(r.Context(), 3*time.Second, func(ctx context.Context) (err error) {
			st, err = rc.Status(ctx)
			return err
		})
		dbErr := check(r.Context(), 2*time.Second, pool.Ping)

		res := readiness{Status: "ok", Checks: map[string]string{"database": "ok"}}
		code := http.StatusOK
		if err := <-routingErr; err != nil {
			res.Status = "degraded"
			res.Checks["routing"] = "unavailable"
		} else {
			res.Checks["routing"] = "ok, graph " + time.Unix(st.Tileset, 0).UTC().Format(time.RFC3339)
		}
		if err := <-dbErr; err != nil {
			res.Status = "unavailable"
			res.Checks["database"] = "unavailable"
			code = http.StatusServiceUnavailable
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(code)
		_ = json.NewEncoder(w).Encode(res)
	})
}

// /map — страница SPA. Без точного маршрута ServeMux добавляет слеш и передаёт
// закладку пользователя обработчику тайлов, где страница получает 404.
func mountWebRoutes(mux *http.ServeMux, webHandler, mapHandler http.Handler) {
	mux.Handle("GET /map", webHandler)
	mux.Handle("GET /map/{$}", webHandler)
	mux.Handle("/map/", mapHandler)
	mux.Handle("/tiles/", mapHandler)
	mux.Handle("/", webHandler)
}
