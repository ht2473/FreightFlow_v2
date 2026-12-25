package scenario

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"math"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river/rivertype"

	"freightflow/internal/ingest/sources/osm/osmtest"
	"freightflow/internal/platform/dbtest"
	"freightflow/internal/platform/jobs"
	"freightflow/internal/routing"
)

// fakeRouting — предсказуемая маршрутизация: время до цели — 10 мин на километр по прямой;
// перекрытие участка добавляет 5 мин объектам в 1 км от него; область отрезает объекты внутри.
type fakeRouting struct {
	built   time.Time
	target  routing.Point
	calls   atomic.Int64
	sources atomic.Int64
	isoReqs atomic.Int64
	// top — рейтинг критичности для пакета устойчивости.
	top []routing.CriticalElementRef
}

var fakeExclusion = routing.Point{Lon: 37.72, Lat: 55.735}

func (f *fakeRouting) ProfileByCode(_ context.Context, code string) (routing.Profile, error) {
	return routing.Profile{Code: code, Name: code, GrossT: 12}, nil
}
func (f *fakeRouting) Rules(context.Context) ([]routing.ZoneRule, error) { return nil, nil }
func (f *fakeRouting) ZoneRing(context.Context, string) ([]routing.Ring, error) {
	return nil, nil
}

func (f *fakeRouting) BlockedPoints(context.Context, []routing.Point, []routing.ZoneDecision) ([]routing.BlockedPoint, error) {
	return nil, nil
}

func km(a, b routing.Point) float64 {
	dy := (a.Lat - b.Lat) * 111.32
	dx := (a.Lon - b.Lon) * 111.32 * math.Cos(a.Lat*math.Pi/180)
	return math.Hypot(dx, dy)
}

func inside(p routing.Point, r routing.Ring) bool {
	lo, hi := r[0], r[0]
	for _, v := range r {
		lo = [2]float64{min(lo[0], v[0]), min(lo[1], v[1])}
		hi = [2]float64{max(hi[0], v[0]), max(hi[1], v[1])}
	}
	return p.Lon >= lo[0] && p.Lon <= hi[0] && p.Lat >= lo[1] && p.Lat <= hi[1]
}

func (f *fakeRouting) Nearest(_ context.Context, in routing.NearestInput) ([]float64, []float64, error) {
	f.calls.Add(1)
	f.sources.Add(int64(len(in.Sources)))
	mins, kms := make([]float64, len(in.Sources)), make([]float64, len(in.Sources))
	for i, s := range in.Sources {
		d := km(s, in.Targets[0])
		mins[i], kms[i] = 10*d, d
		for _, r := range in.Exclude.Polygons {
			if inside(s, r) {
				mins[i], kms[i] = -1, -1
			}
		}
		if len(in.Exclude.Locations) > 0 && mins[i] >= 0 && km(s, fakeExclusion) < 1 {
			mins[i] += 5
		}
	}
	if in.Progress != nil {
		in.Progress(1, 1)
	}
	return mins, kms, nil
}

func (f *fakeRouting) IsochroneWith(_ context.Context, o routing.Point, _ routing.Profile, minutes []int, _ time.Time,
	ex routing.Exclusions,
) (json.RawMessage, error) {
	f.isoReqs.Add(1)
	size := 0.01
	if len(ex.Locations) > 0 {
		size = 0.005
	}
	var feats []any
	for _, m := range minutes {
		d := size * float64(m) / 15
		ring := [][2]float64{{o.Lon - d, o.Lat - d}, {o.Lon + d, o.Lat - d}, {o.Lon + d, o.Lat + d}, {o.Lon - d, o.Lat + d}, {o.Lon - d, o.Lat - d}}
		feats = append(feats, map[string]any{
			"type": "Feature", "properties": map[string]any{"contour": m},
			"geometry": map[string]any{"type": "Polygon", "coordinates": [][][2]float64{ring}},
		})
	}
	return json.Marshal(map[string]any{"type": "FeatureCollection", "features": feats})
}

func (f *fakeRouting) SegmentExclusions(_ context.Context, _ string, segs []uuid.UUID) ([]routing.ExcludePoint, error) {
	out := make([]routing.ExcludePoint, len(segs))
	for i := range out {
		out[i] = routing.ExcludePoint{Point: fakeExclusion, Heading: 90}
	}
	return out, nil
}

func (f *fakeRouting) Element(_ context.Context, id int) (routing.CriticalElementRef, error) {
	return routing.CriticalElementRef{ID: id, Kind: "bridge", Name: "Тестовый мост"}, nil
}

func (f *fakeRouting) TopElements(context.Context, int) ([]routing.CriticalElementRef, error) {
	return f.top, nil
}

func (f *fakeRouting) Targets(context.Context) (map[string][]routing.Point, error) {
	return map[string][]routing.Point{"mkad": {f.target}}, nil
}

func (f *fakeRouting) GraphBuiltAt(context.Context) (time.Time, error) { return f.built, nil }

func TestScenarioRun(t *testing.T) {
	t.Parallel()
	pool := dbtest.New(t)
	osmtest.LoadDistrict(t, pool)
	ctx := t.Context()
	user := uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO core.app_user (id, email, name) VALUES ($1, 'scenario@example.com', 'Сценарий')`, user); err != nil {
		t.Fatal(err)
	}
	client, err := jobs.NewInserter(pool, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	fr := &fakeRouting{built: time.Date(2026, 10, 20, 0, 0, 0, 0, time.UTC), target: routing.Point{Lon: 37.84, Lat: 55.74}}
	svc := New(pool, client, fr, nil)

	var facilities int
	var segment uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM infra.facility WHERE status = 'active'`).Scan(&facilities); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT id FROM network.road_segment ORDER BY id LIMIT 1`).Scan(&segment); err != nil {
		t.Fatal(err)
	}
	var iso uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT id FROM infra.facility WHERE status = 'active' ORDER BY id LIMIT 1`).Scan(&iso); err != nil {
		t.Fatal(err)
	}
	if facilities == 0 {
		t.Fatal("fragment has no facilities")
	}

	if _, err := pool.Exec(ctx, `INSERT INTO core.setting(key,value) VALUES('workspace','{"ScenarioLimit":1,"RepeatPriority":3}')`); err != nil {
		t.Fatal(err)
	}
	sc, err := svc.Create(ctx, user, "Перекрытие участка", "", Params{
		Profile:             "truck_12",
		Closures:            []Closure{{Kind: ClosureSegments, Segments: []uuid.UUID{segment}}},
		NewFacility:         &NewFacility{Name: "Склад", Lon: 37.73, Lat: 55.735},
		IsochroneFacilities: []uuid.UUID{iso},
		IsochroneMinutes:    []int{15, 30},
	})
	if err != nil {
		t.Fatal(err)
	}
	if sc.Status != StatusQueued {
		t.Fatalf("status = %s", sc.Status)
	}
	var inv *ErrInvalid
	if _, limitErr := svc.Create(ctx, user, "Второй расчёт", "", sc.Params); !errors.As(limitErr, &inv) {
		t.Fatalf("limit: %v", limitErr)
	}
	if err := svc.run(ctx, sc.ID); err != nil {
		t.Fatal(err)
	}
	got, err := svc.Get(ctx, user, sc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != StatusDone || got.Summary == nil || got.GraphBuiltAt == nil || !got.GraphBuiltAt.Equal(fr.built) {
		t.Fatalf("scenario = %+v, error %v", got, got.Error)
	}
	sum := got.Summary
	if sum.Facilities != facilities || sum.BaseReused || len(sum.Targets) != 1 {
		t.Fatalf("summary = %+v", sum)
	}

	// Ожидание по той же модели, что у подменной маршрутизации.
	rows, err := pool.Query(ctx, `SELECT ST_X(point), ST_Y(point) FROM infra.facility WHERE status = 'active'`)
	if err != nil {
		t.Fatal(err)
	}
	affected := 0
	for rows.Next() {
		var p routing.Point
		if err := rows.Scan(&p.Lon, &p.Lat); err != nil {
			t.Fatal(err)
		}
		if km(p, fakeExclusion) < 1 {
			affected++
		}
	}
	rows.Close()
	ts := sum.Targets[0]
	if ts.Affected != affected || ts.Lost != 0 || math.Abs(ts.DelayMin-5*float64(affected)) > 0.01 {
		t.Errorf("target summary = %+v, want %d affected by 5 min", ts, affected)
	}
	if len(sum.Closures) != 1 || sum.Closures[0].Segments != 1 || sum.Closures[0].Excluded != 1 {
		t.Errorf("closures = %+v", sum.Closures)
	}
	if len(sum.NewFacility) != 1 || sum.NewFacility[0].BaseMin == nil || *sum.NewFacility[0].ScenarioMin-*sum.NewFacility[0].BaseMin != 5 {
		t.Errorf("new facility = %+v", sum.NewFacility)
	}

	var deltas int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM scenario.facility_delta WHERE scenario_id = $1`, sc.ID).Scan(&deltas); err != nil {
		t.Fatal(err)
	}
	if deltas != facilities+1 {
		t.Errorf("deltas = %d, want %d", deltas, facilities+1)
	}
	changed, err := svc.Facilities(ctx, user, sc.ID, "mkad", false, 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(changed) != affected+1 { // и новый объект
		t.Errorf("changed facilities = %d, want %d", len(changed), affected+1)
	}
	if affected > 0 {
		districts, err := svc.Districts(ctx, user, sc.ID, "mkad")
		if err != nil || len(districts) == 0 || districts[0].Affected == 0 {
			t.Errorf("districts = %+v, %v", districts, err)
		}
	}

	// Две точки × два варианта, площадь сценария меньше базы.
	if len(sum.Isochrones) != 4 || fr.isoReqs.Load() != 4 {
		t.Fatalf("isochrones = %+v (requests %d)", sum.Isochrones, fr.isoReqs.Load())
	}
	for _, i := range sum.Isochrones {
		if !(i.ScenarioKm2 < i.BaseKm2) || i.Name == "" {
			t.Errorf("isochrone %+v: scenario area must be smaller", i)
		}
	}
	gj, err := svc.Isochrones(ctx, user, sc.ID)
	if err != nil {
		t.Fatal(err)
	}
	var fc struct{ Features []json.RawMessage }
	if err := json.Unmarshal(gj, &fc); err != nil || len(fc.Features) != 8 {
		t.Errorf("geojson features = %d, %v", len(fc.Features), err)
	}

	cl, err := svc.Closures(ctx, user, sc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(cl, &fc); err != nil || len(fc.Features) != 1 {
		t.Errorf("closure features = %d, %v", len(fc.Features), err)
	}

	var events int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM notify.outbox WHERE type = 'scenario.computed' AND payload->>'id' = $1`,
		sc.ID.String()).Scan(&events); err != nil || events != 1 {
		t.Errorf("scenario.computed events = %d, %v", events, err)
	}

	// Чужой пользователь сценария не видит.
	if _, err := svc.Get(ctx, uuid.New(), sc.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("foreign get: %v", err)
	}

	// База без правил зон из показателей доступности того же графа: меньше запросов матриц.
	if _, err := pool.Exec(ctx, `
		INSERT INTO analytics.accessibility (facility_id, profile_code, target_kind, minutes, km, graph_built_at)
		SELECT id, 'truck_12', 'mkad', 1, 1, $1 FROM infra.facility WHERE status = 'active'`, fr.built); err != nil {
		t.Fatal(err)
	}
	before := fr.calls.Load()
	if _, err := svc.Rerun(ctx, user, sc.ID); err != nil {
		t.Fatal(err)
	}
	var priority int
	if err := pool.QueryRow(ctx, `SELECT j.priority FROM queue.river_job j JOIN scenario.scenario s ON s.job_id=j.id WHERE s.id=$1`, sc.ID).Scan(&priority); err != nil || priority != 3 {
		t.Fatalf("priority %d: %v", priority, err)
	}
	if err := svc.run(ctx, sc.ID); err != nil {
		t.Fatal(err)
	}
	again, _ := svc.Get(ctx, user, sc.ID)
	// База — показатели (1 мин), сценарий — подменная модель: время растёт у всех объектов.
	if !again.Summary.BaseReused || again.Summary.Targets[0].Affected != facilities {
		t.Errorf("reused summary = %+v", again.Summary.Targets)
	}
	// Сценарий и отдельно новый объект для базы.
	if n := fr.calls.Load() - before; n != 2 {
		t.Errorf("matrix calls = %d, want 2", n)
	}

	before = fr.calls.Load()
	prevIso := fr.isoReqs.Load()
	added, err := svc.Create(ctx, user, "Только новый объект", "", Params{Profile: "truck_12", NewFacility: sc.Params.NewFacility, IsochroneMinutes: []int{15}})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.run(ctx, added.ID); err != nil {
		t.Fatal(err)
	}
	gotNew, err := svc.Get(ctx, user, added.ID)
	if err != nil {
		t.Fatal(err)
	}
	if fr.calls.Load()-before != 1 || fr.isoReqs.Load()-prevIso != 1 || gotNew.Summary.Targets[0].Affected != 0 || len(gotNew.Summary.Isochrones) != 1 || gotNew.Summary.Isochrones[0].BaseKm2 != gotNew.Summary.Isochrones[0].ScenarioKm2 {
		t.Fatalf("unexpected new facility result: %+v", gotNew.Summary)
	}
	if len(gotNew.Summary.Coverage) != 1 || gotNew.Summary.Coverage[0].BaseKm2 != 0 || gotNew.Summary.Coverage[0].ScenarioKm2 <= 0 {
		t.Fatalf("покрытие нового объекта %+v", gotNew.Summary.Coverage)
	}
	absent := uuid.New()
	if _, err := svc.Create(ctx, user, "Нет такого объекта", "", Params{Profile: "truck_12", ClosedFacilityID: &absent}); !errors.As(err, &inv) {
		t.Fatalf("неизвестный объект: %v", err)
	}
	before = fr.calls.Load()
	prevIso = fr.isoReqs.Load()
	closed, err := svc.Create(ctx, user, "Закрытие", "", Params{Profile: "truck_12", ClosedFacilityID: &iso, IsochroneFacilities: []uuid.UUID{iso}, IsochroneMinutes: []int{15}})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.run(ctx, closed.ID); err != nil {
		t.Fatal(err)
	}
	after, err := svc.Get(ctx, user, closed.ID)
	if err != nil {
		t.Fatal(err)
	}
	if after.Summary == nil || after.Summary.ClosedFacilityName == "" || len(after.Summary.Coverage) != 1 || after.Summary.Coverage[0].BaseKm2 <= 0 ||
		after.Summary.Coverage[0].ScenarioKm2 != 0 || after.Summary.Targets[0].Lost != 0 || fr.isoReqs.Load()-prevIso != 1 || fr.calls.Load() != before {
		t.Fatalf("закрытие изменило дорожную сеть или неверный охват: %+v", after.Summary)
	}
	if _, err := svc.closingName(ctx, closed.Params); err != nil {
		t.Fatalf("исходный объект должен остаться активным: %v", err)
	}
	// Перенос в ту же точку не меняет суммарную площадь. Добавление второй
	// точки в тех же координатах не должно удваивать её.
	var replacement NewFacility
	if err := pool.QueryRow(ctx, `SELECT ST_X(point),ST_Y(point) FROM infra.facility WHERE id=$1`, iso).Scan(&replacement.Lon, &replacement.Lat); err != nil {
		t.Fatal(err)
	}
	for _, closing := range []*uuid.UUID{&iso, nil} {
		change, err := svc.Create(ctx, user, "Замена или дублирование", "", Params{Profile: "truck_12", ClosedFacilityID: closing, NewFacility: &replacement, IsochroneFacilities: []uuid.UUID{iso}, IsochroneMinutes: []int{15}})
		if err != nil {
			t.Fatal(err)
		}
		if err := svc.run(ctx, change.ID); err != nil {
			t.Fatal(err)
		}
		res, err := svc.Get(ctx, user, change.ID)
		if err != nil {
			t.Fatal(err)
		}
		if res.Summary == nil || len(res.Summary.Coverage) != 1 || res.Summary.Coverage[0].BaseKm2 != res.Summary.Coverage[0].ScenarioKm2 || res.Summary.Coverage[0].BaseKm2 <= 0 {
			t.Fatalf("зона обслуживания в тех же координатах изменилась: %+v", res.Summary)
		}
	}
	queued, err := svc.Rerun(ctx, user, sc.ID)
	if err != nil || queued.Summary != nil {
		t.Fatalf("rerun: %v", err)
	}
	queued, _ = svc.Get(ctx, user, sc.ID)
	if _, err = svc.Cancel(ctx, uuid.New(), sc.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("foreign cancel %v", err)
	}
	canceled, err := svc.Cancel(ctx, user, sc.ID)
	if err != nil || canceled.Status != StatusCancelled || canceled.FinishedAt == nil {
		t.Fatalf("cancel: %v", err)
	}
	var state string
	if err = pool.QueryRow(ctx, `SELECT state::text FROM queue.river_job WHERE id=$1`, queued.jobID).Scan(&state); err != nil || state != string(rivertype.JobStateCancelled) {
		t.Fatalf("river: %s %v", state, err)
	}
	if _, err = svc.Rerun(ctx, user, sc.ID); err != nil {
		t.Fatal(err)
	}
	if err = svc.runJob(ctx, sc.ID, queued.jobID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("stale worker: %v", err)
	}
	if err = svc.run(ctx, sc.ID); err != nil {
		t.Fatal(err)
	}
	late, err := svc.Cancel(ctx, user, sc.ID)
	if err != nil || late.Status != StatusDone || late.Progress.Done != late.Progress.Total {
		t.Fatalf("late cancel: %+v %v", late, err)
	}
	if err := svc.Delete(ctx, user, sc.ID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM scenario.facility_delta WHERE scenario_id = $1`, sc.ID).Scan(&deltas); err != nil || deltas != 0 {
		t.Errorf("deltas after delete = %d, %v", deltas, err)
	}
}

func TestScenarioFailure(t *testing.T) {
	t.Parallel()
	pool := dbtest.New(t)
	ctx := t.Context()
	user := uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO core.app_user (id, email, name) VALUES ($1, 'fail@example.com', 'Ошибка')`, user); err != nil {
		t.Fatal(err)
	}
	client, err := jobs.NewInserter(pool, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	fr := &failingRouting{fakeRouting{built: time.Now()}}
	svc := New(pool, client, fr, nil)
	sc, err := svc.Create(ctx, user, "Без службы", "", Params{Profile: "truck_12", NewFacility: &NewFacility{Lon: 37.6, Lat: 55.7}})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.run(ctx, sc.ID); err == nil {
		t.Fatal("run must fail")
	}
	got, _ := svc.Get(ctx, user, sc.ID)
	if got.Status != StatusFailed || got.Error == nil || *got.Error != "Служба маршрутизации недоступна" {
		t.Errorf("failed scenario = %s, %v", got.Status, got.Error)
	}
}

type failingRouting struct{ fakeRouting }

func (f *failingRouting) GraphBuiltAt(context.Context) (time.Time, error) {
	return time.Time{}, routing.ErrUnavailable
}

type blockingRouting struct {
	*fakeRouting
	started, stopped chan struct{}
}

func (f *blockingRouting) Nearest(ctx context.Context, _ routing.NearestInput) ([]float64, []float64, error) {
	close(f.started)
	<-ctx.Done()
	close(f.stopped)
	return nil, nil, ctx.Err()
}

func TestRunningCancel(t *testing.T) {
	pool := dbtest.New(t)
	osmtest.LoadDistrict(t, pool)
	ctx := t.Context()
	uid := uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO core.app_user (id,email,name) VALUES($1,'stop@example.invalid','Отмена')`, uid); err != nil {
		t.Fatal(err)
	}
	log := slog.New(slog.DiscardHandler)
	client, err := jobs.NewInserter(pool, log)
	if err != nil {
		t.Fatal(err)
	}
	route := &blockingRouting{fakeRouting: &fakeRouting{built: time.Now()}, started: make(chan struct{}), stopped: make(chan struct{})}
	svc := New(pool, client, route, nil)
	reg := jobs.NewRegistry()
	var workerLog bytes.Buffer
	jobs.Register(reg, &RunWorker{Service: svc, Log: slog.New(slog.NewTextHandler(&workerLog, nil))})
	worker, err := jobs.NewWorker(pool, log, reg, jobs.Observability{})
	if err != nil {
		t.Fatal(err)
	}
	wctx, cancel := context.WithCancel(ctx)
	if err := worker.Start(wctx); err != nil {
		cancel()
		t.Fatal(err)
	}
	defer func() {
		cancel()
		stop, done := context.WithTimeout(context.Background(), 4*time.Second)
		defer done()
		_ = worker.StopAndCancel(stop)
	}()
	sc, err := svc.Create(ctx, uid, "Остановка", "", Params{Profile: "truck_12", NewFacility: &NewFacility{Name: "Склад", Lon: 37.7, Lat: 55.74}})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-route.started:
	case <-time.After(8 * time.Second):
		t.Fatal("worker did not start")
	}
	got, err := svc.Cancel(ctx, uid, sc.ID)
	if err != nil || got.Status != StatusCancelled {
		t.Fatalf("cancel: %v %v", got, err)
	}
	select {
	case <-route.stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("routing request did not stop")
	}
	stop, done := context.WithTimeout(ctx, 5*time.Second)
	defer done()
	if err := worker.Stop(stop); err != nil {
		t.Fatal(err)
	}
	got, err = svc.Get(ctx, uid, sc.ID)
	if err != nil || got.Status != StatusCancelled || got.Summary != nil {
		t.Fatalf("late result: %v %v", got, err)
	}
	if !bytes.Contains(workerLog.Bytes(), []byte("scenario canceled")) || bytes.Contains(workerLog.Bytes(), []byte("scenario failed")) {
		t.Fatalf("unexpected worker log: %s", workerLog.String())
	}
}

func TestConcurrentScenarioLimitPerUser(t *testing.T) {
	t.Parallel()
	pool := dbtest.New(t)
	ctx := t.Context()
	first, second := uuid.New(), uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO core.app_user(id,email,name) VALUES($1,'first@example.com','Первый'),($2,'second@example.com','Второй')`, first, second); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO core.setting(key,value) VALUES('workspace','{"ScenarioLimit":1}')`); err != nil {
		t.Fatal(err)
	}
	client, err := jobs.NewInserter(pool, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	svc := New(pool, client, &fakeRouting{}, nil)
	create := func(user uuid.UUID) (*Scenario, error) {
		return svc.Create(ctx, user, "Тест очереди", "", Params{Profile: "truck_12", NewFacility: &NewFacility{Name: "Склад", Lon: 37.73, Lat: 55.735}})
	}
	type result struct {
		user uuid.UUID
		sc   *Scenario
		err  error
	}
	done := make(chan result, 4)
	start := make(chan struct{})
	for _, user := range []uuid.UUID{first, second, first, second} {
		go func() { <-start; sc, err := create(user); done <- result{user, sc, err} }()
	}
	close(start)
	active := map[uuid.UUID]uuid.UUID{}
	for range 4 {
		r := <-done
		var invalid *ErrInvalid
		if errors.As(r.err, &invalid) {
			continue
		}
		if r.err != nil {
			t.Fatal(r.err)
		}
		if _, ok := active[r.user]; ok {
			t.Fatal("limit exceeded")
		}
		active[r.user] = r.sc.ID
	}
	if len(active) != 2 {
		t.Fatal(active)
	}
	var count int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM scenario.scenario`).Scan(&count); err != nil || count != 2 {
		t.Fatal(count, err)
	}
	if _, err = svc.Cancel(ctx, first, active[first]); err != nil {
		t.Fatal(err)
	}
	if _, err = create(first); err != nil {
		t.Fatal(err)
	}
}

func TestPartialBase(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	pool := dbtest.New(t)
	user := uuid.New()
	if _, err := pool.Exec(ctx, "insert into core.app_user (id,email,name) values ($1,'partial@example.com','Тест')", user); err != nil {
		t.Fatal(err)
	}
	client, err := jobs.NewInserter(pool, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	fr := &fakeRouting{built: time.Date(2026, 10, 20, 0, 0, 0, 0, time.UTC), target: routing.Point{Lon: 37.84, Lat: 55.74}}
	svc := New(pool, client, fr, nil)
	if _, err = pool.Exec(ctx, `INSERT INTO infra.facility (id,type_code,point,confidence,osm_type,osm_id,source_code)
 SELECT gen_random_uuid(),'warehouse',ST_SetSRID(ST_Point(37.71+i*0.0001,55.7),4326),1,'w',i,'test' FROM generate_series(1,105) i`); err != nil {
		t.Fatal(err)
	}
	// Недостижимая цель — готовый результат. Другая версия графа и пробел в базе — нет.
	if _, err = pool.Exec(ctx, `INSERT INTO analytics.accessibility(facility_id,profile_code,target_kind,minutes,graph_built_at)
 SELECT id,'truck_12','mkad', CASE WHEN osm_id=3 THEN NULL ELSE 7 END,
 $1::timestamptz - CASE WHEN osm_id=10 THEN interval '1 day' ELSE interval '0' END FROM infra.facility WHERE osm_id<>18`, fr.built); err != nil {
		t.Fatal(err)
	}
	sc, err := svc.Create(ctx, user, "Новый склад", "", Params{Profile: "truck_12", NewFacility: &NewFacility{Name: "Склад", Lon: 37.73, Lat: 55.735}, IsochroneMinutes: []int{15}})
	if err != nil {
		t.Fatal(err)
	}
	if err = svc.run(ctx, sc.ID); err != nil {
		t.Fatal(err)
	}
	got, err := svc.Get(ctx, user, sc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Summary == nil || !got.Summary.BaseReused || fr.sources.Load() != 3 || got.Progress.Done != 3 || got.Progress.Total != 3 {
		t.Fatalf("requests %d, progress %+v", fr.sources.Load(), got.Progress)
	}
	var total, known, unreachable, changed int
	if err = pool.QueryRow(ctx, `SELECT count(*), count(*) FILTER(WHERE base_min=7), count(*) FILTER(WHERE base_status='unreachable'), count(*) FILTER(WHERE base_min IS DISTINCT FROM scenario_min OR base_status<>scenario_status) FROM scenario.facility_delta WHERE scenario_id=$1`, sc.ID).Scan(&total, &known, &unreachable, &changed); err != nil {
		t.Fatal(err)
	}
	if total != 106 || known != 102 || unreachable != 1 || changed != 0 {
		t.Fatalf("rows %d known %d unreachable %d changed %d", total, known, unreachable, changed)
	}
}
