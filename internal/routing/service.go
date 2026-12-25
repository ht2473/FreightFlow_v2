package routing

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"freightflow/internal/platform/cache"
)

// Service строит маршруты грузовиков с политикой зон и объясняет обходы.
type Service struct {
	pool *pgxpool.Pool
	vh   *Client
	// Повторы одинаковых запросов (тот же ТС, точки, пропуска и минута отправления).
	batches    *cache.TTL[batchTimes]
	routes     *cache.TTL[RouteOutput]
	isochrones *cache.TTL[IsochroneOutput]
}

// Повторы запросов маршрутов и изохрон хранятся repeatTTL; записей — не больше repeatMax.
const (
	repeatTTL = 5 * time.Minute
	repeatMax = 256
)

// NewService создаёт сервис.
func NewService(pool *pgxpool.Pool, vh *Client) *Service {
	return &Service{
		pool: pool, vh: vh, batches: cache.New[batchTimes](30*time.Minute, 512),
		routes: cache.New[RouteOutput](repeatTTL, repeatMax), isochrones: cache.New[IsochroneOutput](repeatTTL, repeatMax),
	}
}

// repeatKey — ключ повтора: вид запроса, параметры и минута отправления.
func repeatKey(kind string, in any, depart time.Time) string {
	b, _ := json.Marshal(in)
	h := sha256.New()
	h.Write([]byte(kind))
	h.Write(b)
	h.Write([]byte(depart.Truncate(time.Minute).Format(time.RFC3339)))
	return hex.EncodeToString(h.Sum(nil))
}

// Profile — профиль ТС (ref.vehicle_profile или параметры пользователя).
type Profile struct {
	Code, Name                                            string
	GrossT, PayloadT, AxleLoadT, HeightM, WidthM, LengthM float64
	EcoClass                                              int
	Hazmat                                                bool
}

func (p Profile) vehicle() Vehicle {
	return Vehicle{GrossT: p.GrossT, PayloadT: p.PayloadT, EcoClass: p.EcoClass, Hazmat: p.Hazmat}
}

func (p Profile) truck() *Truck {
	return &Truck{Weight: p.GrossT, AxleLoad: p.AxleLoadT, Height: p.HeightM, Width: p.WidthM, Length: p.LengthM, Hazmat: p.Hazmat}
}

// Profiles возвращает типовые профили ТС.
func (s *Service) Profiles(ctx context.Context) ([]Profile, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT code, name, gross_t::float8, payload_t::float8, axle_load_t::float8, height_m::float8, width_m::float8,
		       length_m::float8, eco_class, hazmat
		FROM ref.vehicle_profile ORDER BY ord, code`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Profile, error) {
		var p Profile
		err := row.Scan(&p.Code, &p.Name, &p.GrossT, &p.PayloadT, &p.AxleLoadT, &p.HeightM, &p.WidthM, &p.LengthM,
			&p.EcoClass, &p.Hazmat)
		return p, err
	})
}

// RouteInput — запрос маршрута.
type RouteInput struct {
	Points     []Point
	Profile    Profile
	Passes     []Pass
	Depart     time.Time
	Alternates int
}

// Avoided — ограничение или зона на пути «без ограничений», которых маршрут грузовика избегает.
type Avoided struct {
	Kind     string
	Street   string
	Value    *float64
	Origins  []string
	Segments int
	LengthM  float64
}

// RouteOutput — маршруты грузовика, путь «без ограничений» для сравнения, решения по зонам и
// перечень обойдённого.
type RouteOutput struct {
	Routes   []Route
	Baseline *Route
	Zones    []ZoneDecision
	// Blocked — точки внутри зон, закрытых для этого ТС: маршрут не строится.
	Blocked []BlockedPoint
	// AvoidedZones — закрытые зоны, через которые проходит путь «без ограничений».
	AvoidedZones []string
	Avoided      []Avoided
}

// BlockedPoint — точка маршрута в закрытой зоне.
type BlockedPoint struct {
	Index int
	Zone  string
}

// zoneOrder — зоны от внешней к внутренней: закрытая внешняя зона включает внутренние.
var zoneOrder = []string{"mkad", "ttk", "sk"}

// ErrBlocked — точка маршрута внутри зоны, закрытой для ТС.
var ErrBlocked = errors.New("routing: point inside a forbidden zone")

// Route строит маршрут: решения по зонам, исключение закрытых зон, маршрут грузовика, путь легкового
// автомобиля без ограничений и сравнение их.
func (s *Service) Route(ctx context.Context, in RouteInput) (RouteOutput, error) {
	depart := in.Depart
	if depart.IsZero() {
		depart = time.Now()
	}
	key := repeatKey("route", in, depart)
	if out, ok := s.routes.Get(key); ok {
		return out, nil
	}
	out, err := s.route(ctx, in, depart)
	if err == nil {
		s.routes.Set(key, out)
	}
	return out, err
}

func (s *Service) route(ctx context.Context, in RouteInput, depart time.Time) (RouteOutput, error) {
	var out RouteOutput
	rules, err := LoadRules(ctx, s.pool)
	if err != nil {
		return out, fmt.Errorf("zone rules: %w", err)
	}
	out.Zones = Decide(rules, in.Profile.vehicle(), in.Passes, depart)
	closed := outermostClosed(out.Zones)
	var exclude []Ring
	if closed != "" {
		rings, err := ZoneRings(ctx, s.pool, []string{closed})
		if err != nil {
			return out, err
		}
		exclude = rings[closed]
		if out.Blocked, err = s.blocked(ctx, in.Points, out.Zones); err != nil {
			return out, err
		}
	}
	baseline, err := s.vh.Route(ctx, RouteRequest{Locations: in.Points, Costing: "auto"})
	if err == nil && len(baseline) > 0 {
		out.Baseline = &baseline[0]
	}
	if len(out.Blocked) > 0 {
		return out, ErrBlocked
	}
	out.Routes, err = s.vh.truckRoutes(ctx, RouteRequest{
		Locations: in.Points, Costing: "truck", Truck: in.Profile.truck(), Exclude: exclude,
		Depart: in.Depart, Alternates: in.Alternates,
	})
	if err != nil {
		return out, err
	}
	if out.Baseline != nil {
		if out.Avoided, err = s.avoided(ctx, *out.Baseline, in.Profile); err != nil {
			return out, err
		}
	}
	if err = s.routeZones(ctx, &out); err != nil {
		return out, err
	}
	return out, nil
}

func outermostClosed(ds []ZoneDecision) string {
	closed := map[string]bool{}
	for _, d := range ds {
		if d.Forbidden {
			closed[d.Zone] = true
		}
	}
	for _, z := range zoneOrder {
		if closed[z] {
			return z
		}
	}
	return ""
}

// blocked — точки внутри самой внутренней закрытой зоны, в которой они лежат.
func (s *Service) blocked(ctx context.Context, points []Point, ds []ZoneDecision) ([]BlockedPoint, error) {
	var closed []string
	for _, d := range ds {
		if d.Forbidden {
			closed = append(closed, d.Zone)
		}
	}
	var out []BlockedPoint
	for i, p := range points {
		var zone *string
		err := s.pool.QueryRow(ctx, `
			SELECT code FROM territory.ring_zone
			WHERE code = ANY ($1) AND ST_Intersects(zone, ST_SetSRID(ST_MakePoint($2, $3), 4326))
			ORDER BY ord LIMIT 1`, closed, p.Lon, p.Lat).Scan(&zone)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		if zone != nil {
			out = append(out, BlockedPoint{Index: i, Zone: *zone})
		}
	}
	return out, nil
}

func lineJSON(r Route) ([]byte, error) {
	var coords [][2]float64
	for _, l := range r.Legs {
		for _, p := range l.Shape {
			coords = append(coords, [2]float64{p.Lon, p.Lat})
		}
	}
	if len(coords) < 2 {
		return nil, nil
	}
	return json.Marshal(map[string]any{"type": "LineString", "coordinates": coords})
}

// avoided — ограничения действующих данных (ручные, знаки, OSM) на участках пути «без
// ограничений», которые запрещают проезд этому ТС. Участок считается на пути, если линия пути идёт
// вдоль него большей частью длины (в коридоре 8 м).
func (s *Service) avoided(ctx context.Context, baseline Route, p Profile) ([]Avoided, error) {
	line, err := lineJSON(baseline)
	if err != nil || line == nil {
		return nil, err
	}
	// Участки пути — линии OSM, по которым служба провела путь (граф собран из тех же линий);
	// если сопоставление не удалось (длинный путь сверх предела службы) — по коридору 8 м.
	ways, err := s.routeWays(ctx, baseline)
	segments, path := `SELECT s.id, s.name, s.length_m FROM network.road_segment s WHERE s.osm_id = ANY ($1::bigint[])`, any(ways)
	if err != nil || len(ways) == 0 {
		segments = `
		    SELECT s.id, s.name, s.length_m
		    FROM network.road_segment s,
		         (SELECT ST_Buffer(ST_SetSRID(ST_GeomFromGeoJSON($1::text), 4326)::geography, 8)::geometry AS corridor) b
		    WHERE s.geom && b.corridor AND ST_Intersects(s.geom, b.corridor)
		      AND ST_Length(ST_Intersection(s.geom, b.corridor)::geography) > 0.6 * s.length_m`
		path = string(line)
	}
	rows, err := s.pool.Query(ctx, `
		WITH seg AS MATERIALIZED (`+segments+`
		)
		SELECT e.kind, coalesce(seg.name, ''), e.value::float8, coalesce(e.origins, '{}'), count(*), sum(seg.length_m)
		FROM seg JOIN network.restriction_effective e ON e.segment_id = seg.id
		-- Список участков — внутрь представления (см. facility.restrictions).
		WHERE e.segment_id = ANY (ARRAY(SELECT id FROM seg))
		  AND (e.condition IS NULL OR NOT network.time_based(e.condition))
		  AND ((e.kind IN ('hgv_ban', 'motor_vehicle_ban') AND coalesce(e.condition, '') NOT ILIKE '%destination%'
		        AND coalesce(e.condition, '') NOT ILIKE '%въезд%')
		       OR (e.kind = 'hazmat_ban' AND $2)
		       OR (e.kind = 'maxweight' AND e.value < $3)
		       OR (e.kind = 'maxaxleload' AND e.value < $4)
		       OR (e.kind = 'maxheight' AND e.value < $5)
		       OR (e.kind = 'maxwidth' AND e.value < $6)
		       OR (e.kind = 'maxlength' AND e.value < $7))
		GROUP BY e.kind, seg.name, e.value, e.origins
		ORDER BY sum(seg.length_m) DESC
		LIMIT 50`, path, p.Hazmat, p.GrossT, p.AxleLoadT, p.HeightM, p.WidthM, p.LengthM)
	if err != nil {
		return nil, fmt.Errorf("avoided restrictions: %w", err)
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Avoided, error) {
		var a Avoided
		err := row.Scan(&a.Kind, &a.Street, &a.Value, &a.Origins, &a.Segments, &a.LengthM)
		return a, err
	})
}

// routeWays — линии OSM пути легкового автомобиля по сопоставлению с графом службы.
func (s *Service) routeWays(ctx context.Context, r Route) ([]int64, error) {
	var shape []Point
	for _, l := range r.Legs {
		shape = append(shape, l.Shape...)
	}
	edges, err := s.vh.TraceAttributes(ctx, shape, "auto", nil)
	if err != nil {
		return nil, err
	}
	seen := map[int64]bool{}
	var ways []int64
	for _, e := range edges {
		if e.WayID != 0 && !seen[e.WayID] {
			seen[e.WayID] = true
			ways = append(ways, e.WayID)
		}
	}
	return ways, nil
}

// Один буфер на зону для всех вариантов и пути легкового автомобиля.
// Добавляем 40 м, как при исключении закрытых зон: кольцо входит в зону.
func (s *Service) routeZones(ctx context.Context, out *RouteOutput) error {
	lines := make([]string, 0, len(out.Routes)+1)
	routes := make([]*Route, 0, cap(lines))
	for i := range out.Routes {
		routes = append(routes, &out.Routes[i])
	}
	if out.Baseline != nil {
		routes = append(routes, out.Baseline)
	}
	for _, route := range routes {
		line, err := lineJSON(*route)
		if err != nil {
			return err
		}
		lines = append(lines, string(line))
	}
	rows, err := s.pool.Query(ctx, `
 WITH rings AS MATERIALIZED (
   SELECT code,ord,ST_Buffer(zone::geography,40)::geometry AS geom
   FROM territory.ring_zone WHERE code = ANY($2::text[]) AND zone IS NOT NULL
 ), paths AS MATERIALIZED (
   SELECT n,ST_SetSRID(ST_GeomFromGeoJSON(NULLIF(line,'')),4326) AS geom
   FROM unnest($1::text[]) WITH ORDINALITY AS p(line,n)
 )
 SELECT n, ARRAY(SELECT r.code FROM rings r WHERE ST_Intersects(r.geom,p.geom) ORDER BY r.ord),
   (SELECT count(*) FROM rings)
 FROM paths p`, lines, zoneOrder)
	if err != nil {
		return fmt.Errorf("route zones: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var n, count int
		var zones []string
		if err := rows.Scan(&n, &zones, &count); err != nil {
			return err
		}
		route := routes[n-1]
		if count == len(zoneOrder) && lines[n-1] != "" {
			route.CrossedZones = zones
		}
		if route == out.Baseline {
			for _, zone := range zones {
				for _, verdict := range out.Zones {
					if verdict.Zone == zone && verdict.Forbidden {
						out.AvoidedZones = append(out.AvoidedZones, zone)
					}
				}
			}
		}
	}
	return rows.Err()
}

// Status — состояние службы маршрутизации.
func (s *Service) Status(ctx context.Context) (Status, error) { return s.vh.Status(ctx) }

// IsochroneInput — запрос изохрон: точка отправления, ТС, пропуска, время, минуты контуров.
type IsochroneInput struct {
	Origin  Point
	Profile Profile
	Passes  []Pass
	Depart  time.Time
	Minutes []int
}

// IsochroneOutput — контуры доступности (GeoJSON) и решения по зонам; Blocked — точка в
// закрытой зоне.
type IsochroneOutput struct {
	GeoJSON json.RawMessage
	Zones   []ZoneDecision
	Blocked *BlockedPoint
}

// Isochrone строит контуры доступности грузовика за заданное время с исключением закрытых зон.
func (s *Service) Isochrone(ctx context.Context, in IsochroneInput) (IsochroneOutput, error) {
	depart := in.Depart
	if depart.IsZero() {
		depart = time.Now()
	}
	key := repeatKey("isochrone", in, depart)
	if out, ok := s.isochrones.Get(key); ok {
		return out, nil
	}
	out, err := s.isochrone(ctx, in, depart)
	if err == nil {
		s.isochrones.Set(key, out)
	}
	return out, err
}

func (s *Service) isochrone(ctx context.Context, in IsochroneInput, depart time.Time) (IsochroneOutput, error) {
	var out IsochroneOutput
	rules, err := LoadRules(ctx, s.pool)
	if err != nil {
		return out, fmt.Errorf("zone rules: %w", err)
	}
	out.Zones = Decide(rules, in.Profile.vehicle(), in.Passes, depart)
	var exclude []Ring
	if closed := outermostClosed(out.Zones); closed != "" {
		blocked, err := s.blocked(ctx, []Point{in.Origin}, out.Zones)
		if err != nil {
			return out, err
		}
		if len(blocked) > 0 {
			out.Blocked = &blocked[0]
			return out, ErrBlocked
		}
		rings, err := ZoneRings(ctx, s.pool, []string{closed})
		if err != nil {
			return out, err
		}
		exclude = rings[closed]
	}
	out.GeoJSON, err = s.vh.Isochrone(ctx, IsochroneRequest{
		Origin: in.Origin, Costing: "truck", Truck: in.Profile.truck(), Exclude: exclude, Minutes: in.Minutes,
		Depart: in.Depart,
	})
	return out, err
}

// MaxMatrixPairs — предел пар «источник × цель» в матрице (предел службы).
const MaxMatrixPairs = 2500

// ErrMatrixTooLarge — пар источников и целей больше MaxMatrixPairs.
var ErrMatrixTooLarge = errors.New("matrix too large")

// MatrixInput — матрица времени и расстояния грузовика: точки, ТС, пропуска, время отправления.
type MatrixInput struct {
	Sources, Targets []Point
	Profile          Profile
	Passes           []Pass
	Depart           time.Time
}

// MatrixOutput — ячейки «источник × цель» и решения по зонам. Точки в закрытой зоне в расчёт
// не входят: их ячейки недостижимы, а точки перечислены в BlockedSources и BlockedTargets.
type MatrixOutput struct {
	Cells                          [][]Cell
	Zones                          []ZoneDecision
	BlockedSources, BlockedTargets []BlockedPoint
}

// Matrix считает время и расстояние грузовика между точками с исключением закрытых зон.
func (s *Service) Matrix(ctx context.Context, in MatrixInput) (MatrixOutput, error) {
	var out MatrixOutput
	if len(in.Sources)*len(in.Targets) > MaxMatrixPairs {
		return out, ErrMatrixTooLarge
	}
	rules, err := LoadRules(ctx, s.pool)
	if err != nil {
		return out, fmt.Errorf("zone rules: %w", err)
	}
	depart := in.Depart
	if depart.IsZero() {
		depart = time.Now()
	}
	out.Zones = Decide(rules, in.Profile.vehicle(), in.Passes, depart)
	out.Cells = make([][]Cell, len(in.Sources))
	for i := range out.Cells {
		out.Cells[i] = make([]Cell, len(in.Targets))
	}
	var exclude []Ring
	if closed := outermostClosed(out.Zones); closed != "" {
		if out.BlockedSources, err = s.blocked(ctx, in.Sources, out.Zones); err != nil {
			return out, err
		}
		if out.BlockedTargets, err = s.blocked(ctx, in.Targets, out.Zones); err != nil {
			return out, err
		}
		rings, err := ZoneRings(ctx, s.pool, []string{closed})
		if err != nil {
			return out, err
		}
		exclude = rings[closed]
	}
	srcIdx, srcPts := open(in.Sources, out.BlockedSources)
	dstIdx, dstPts := open(in.Targets, out.BlockedTargets)
	if len(srcPts) == 0 || len(dstPts) == 0 {
		return out, nil
	}
	m, err := s.vh.Matrix(ctx, MatrixRequest{
		Sources: srcPts, Targets: dstPts, Costing: "truck", Truck: in.Profile.truck(), Exclude: exclude,
	})
	if err != nil {
		return out, err
	}
	for i, row := range m {
		for j, c := range row {
			out.Cells[srcIdx[i]][dstIdx[j]] = c
		}
	}
	return out, nil
}

// open — точки вне закрытых зон и их номера в исходном списке.
func open(pts []Point, blocked []BlockedPoint) ([]int, []Point) {
	skip := make(map[int]bool, len(blocked))
	for _, b := range blocked {
		skip[b.Index] = true
	}
	var idx []int
	var out []Point
	for i, p := range pts {
		if !skip[i] {
			idx = append(idx, i)
			out = append(out, p)
		}
	}
	return idx, out
}
