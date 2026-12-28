package app

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"freightflow/internal/fleet"
	"freightflow/internal/identity"
	"freightflow/internal/platform/problem"
	"freightflow/internal/platform/ratelimit"
	"freightflow/internal/platform/session"
)

func mountFleet(mux *http.ServeMux, pool *pgxpool.Pool, ids *identity.Service, sessions *session.Manager, requireTOTP bool, roads fleet.Roads, changed fleet.ChangeHook) {
	service := fleet.Service{Pool: pool, Audit: ids, Roads: roads, Changed: changed}
	planning := make(chan struct{}, 2)
	limit := ratelimit.New(200*time.Millisecond, 300)
	handler := func(w http.ResponseWriter, r *http.Request, driver bool) {
		w.Header().Set("Cache-Control", "no-store")
		ctx := r.Context()
		var p identity.Principal
		var err error
		if auth := r.Header.Get("Authorization"); auth != "" {
			if driver {
				problem.Write(w, r, problem.Forbidden)
				return
			}
			scheme, token, ok := strings.Cut(auth, " ")
			if !ok || !strings.EqualFold(scheme, "Bearer") {
				problem.Write(w, r, problem.Unauthorized)
				return
			}
			p, err = ids.AuthenticateAPIToken(ctx, token)
			if err != nil || p.TokenID == nil {
				problem.Write(w, r, problem.Unauthorized)
				return
			}
			if !limit.Allow(p.TokenID.String()) {
				problem.Write(w, r, problem.TooMany)
				return
			}
		} else {
			uid, at, ok := sessions.UserID(ctx)
			if !ok {
				problem.Write(w, r, problem.Unauthorized)
				return
			}
			valid, e := ids.SessionsValidAfter(ctx, uid)
			if e != nil || at.Before(valid.Add(-time.Second)) {
				problem.Write(w, r, problem.Unauthorized)
				return
			}
			p, err = ids.Principal(ctx, uid)
			if err != nil || (requireTOTP && p.NeedsTOTPSetup()) || (r.Method == http.MethodPost && r.Header.Get("X-FreightFlow-Action") != "fleet") {
				problem.Write(w, r, problem.Forbidden)
				return
			}
		}
		if driver && r.PathValue("space") == "" {
			assignments, err := service.Assignments(ctx, p)
			if err != nil {
				writeFleetError(w, r, err)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{"assignments": assignments})
			return
		}
		space, err := uuid.Parse(r.PathValue("space"))
		if err != nil || space == uuid.Nil {
			problem.Write(w, r, problem.BadRequest)
			return
		}
		var c *fleet.Command
		if r.Method == http.MethodPost {
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10))
			dec.DisallowUnknownFields()
			if dec.Decode(&c) != nil || c == nil || dec.Decode(new(any)) != io.EOF {
				problem.Write(w, r, problem.BadRequest)
				return
			}
			if !driver && (c.Action == "previewRoadPlan" || c.Action == "roadPlan") {
				select {
				case planning <- struct{}{}:
					defer func() { <-planning }()
				default:
					problem.Write(w, r, problem.TooMany.WithDetail("Идут другие расчёты автопарка. Повторите через минуту."))
					return
				}
			}
		}
		action := service.Dispatch
		if driver {
			action = service.Driver
		}
		board, err := action(ctx, p, space, r.PathValue("date"), c)
		if err != nil {
			writeFleetError(w, r, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(board)
	}
	dispatch := func(w http.ResponseWriter, r *http.Request) { handler(w, r, false) }
	drive := func(w http.ResponseWriter, r *http.Request) { handler(w, r, true) }
	mux.HandleFunc("GET /api/v1/fleet/{space}/{date}", dispatch)
	mux.HandleFunc("POST /api/v1/fleet/{space}/{date}", dispatch)
	mux.HandleFunc("GET /api/driver/assignments", drive)
	mux.HandleFunc("GET /api/driver/{space}/{date}", drive)
	mux.HandleFunc("POST /api/driver/{space}/{date}", drive)
}

func writeFleetError(w http.ResponseWriter, r *http.Request, err error) {
	var detail *problem.Problem
	switch {
	case errors.As(err, &detail):
		problem.Write(w, r, detail)
	case errors.Is(err, pgx.ErrNoRows):
		problem.Write(w, r, problem.NotFound)
	default:
		problem.Write(w, r, problem.Internal)
	}
}
