package fleet

import (
	"cmp"
	"context"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"

	"freightflow/internal/platform/problem"
	"freightflow/internal/routing"
)

type Depot struct {
	ID string `json:"id"`
	Location
}

type Planning struct {
	End       string  `json:"end"`
	Break     string  `json:"break"`
	BreakMin  int     `json:"breakMin"`
	ReloadMin int     `json:"reloadMin"`
	MaxRuns   int     `json:"maxRuns"`
	PerKm     float64 `json:"perKm"`
	PerHour   float64 `json:"perHour"`
}

type Schedule struct {
	Departure  string  `json:"departure"`
	ReturnAt   string  `json:"returnAt"`
	DistanceKM float64 `json:"distanceKm"`
	Cost       float64 `json:"cost"`
	Stops      []Visit `json:"stops"`
}

type Visit struct {
	ID        string `json:"id"`
	Arrival   string `json:"arrival"`
	Departure string `json:"departure"`
}

func validPasses(keys []string) bool {
	if len(keys) > 6 {
		return false
	}
	for i, key := range keys {
		switch key {
		case "mkad:day", "mkad:night", "ttk:day", "ttk:night", "sk:day", "sk:night":
		default:
			return false
		}
		if slices.Contains(keys[:i], key) {
			return false
		}
	}
	return true
}

func minute(clock string) int {
	t, _ := time.Parse("15:04", clock)
	return t.Hour()*60 + t.Minute()
}
func formatClock(t int) string { return fmt.Sprintf("%02d:%02d", t/60, t%60) }

func (p *Planning) valid(start string) bool {
	return p != nil && validClock(p.End) && p.End > start && p.MaxRuns >= 1 && p.MaxRuns <= 12 &&
		p.ReloadMin >= 0 && p.ReloadMin <= 360 && p.PerKm >= 0 && p.PerKm <= 100000 && p.PerHour >= 0 && p.PerHour <= 100000 &&
		((p.BreakMin == 0 && p.Break == "") || (validClock(p.Break) && p.Break >= start && p.BreakMin > 0 && p.BreakMin <= 180 && minute(p.Break)+p.BreakMin <= minute(p.End)))
}

type Roads interface {
	Profiles(context.Context) ([]routing.Profile, error)
	Matrix(context.Context, routing.MatrixInput) (routing.MatrixOutput, error)
}

type graph struct {
	cells   [][]routing.Cell
	index   map[string]int
	blocked map[int]bool
}

type truckPlan struct {
	vehicle  Vehicle
	graph    *graph
	runs     [][]*Order
	cost     float64
	schedule []Schedule
}

type shift struct {
	Planning
	start, end, pause, resume int
}

// Если операция пересекает перерыв, движение продолжается после него.
// Разгрузку и погрузку начинаем только при наличии непрерывного интервала.
func (s shift) arrival(at, duration int) int {
	if at >= s.resume || at+duration <= s.pause {
		return at + duration
	}
	return s.resume + duration - max(0, s.pause-at)
}

func (s shift) begin(at, duration int) int {
	if at < s.resume && (at >= s.pause || at+duration > s.pause) {
		return s.resume
	}
	return at
}

const (
	capacity    = "Не хватает грузоподъёмности или объёма."
	warehouse   = "Машина работает с другим складом."
	restricted  = "Склад или точка доставки находятся в закрытой зоне. Проверьте пропуска."
	unreachable = "Нет проезда по дорожной сети с этим профилем."
	window      = "Не удалось уложиться в окно доставки."
	overtime    = "Возврат на склад позже конца смены."
	full        = "Достигнут лимит рейсов или остановок."
)

func (s shift) drive(g *graph, at int, from, to string) (int, float64, string) {
	i, j := g.index[from], g.index[to]
	if g.blocked[i] || g.blocked[j] {
		return 0, 0, restricted
	}
	c := g.cells[i][j]
	if !c.Reachable {
		return 0, 0, unreachable
	}
	return s.arrival(at, int(math.Ceil(c.Time/60))), c.Length, ""
}

// Каждая машина загружается на одном складе. Возврат и повторная
// погрузка входят в длительность смены и в оплачиваемое время.
func (s shift) evaluate(v *truckPlan, runs [][]*Order) ([]Schedule, float64, string) {
	at := s.start
	schedules := make([]Schedule, 0, len(runs))
	cost := 0.0
	for i, run := range runs {
		if len(run) > 24 {
			return nil, 0, full
		}
		before := at
		if i > 0 {
			at = s.begin(at, s.ReloadMin) + s.ReloadMin
		}
		at = s.begin(at, 0)
		r := Schedule{Departure: formatClock(at)}
		depot := run[0].DepotID
		origin := depot
		load := Capacity{}
		for _, o := range run {
			load.KG += o.KG
			load.Liters += o.Liters
			if load.KG > v.vehicle.KG || load.Liters > v.vehicle.Liters {
				return nil, 0, capacity
			}
			arrival, km, reason := s.drive(v.graph, at, origin, o.ID)
			if reason != "" {
				return nil, 0, reason
			}
			start := s.begin(max(arrival, minute(o.From)), o.ServiceMin)
			if start > minute(o.Due) {
				return nil, 0, window
			}
			at = start + o.ServiceMin
			if at > s.end {
				return nil, 0, overtime
			}
			r.DistanceKM += km
			r.Stops = append(r.Stops, Visit{ID: o.ID, Arrival: formatClock(start), Departure: formatClock(at)})
			origin = o.ID
		}
		back, km, reason := s.drive(v.graph, at, origin, depot)
		if reason != "" {
			return nil, 0, reason
		}
		if back > s.end {
			return nil, 0, overtime
		}
		r.DistanceKM += km
		r.ReturnAt = formatClock(back)
		r.Cost = math.Round((s.PerKm*r.DistanceKM+s.PerHour*float64(back-before)/60)*100) / 100
		cost += r.Cost
		if s.PerKm == 0 && s.PerHour == 0 {
			cost += float64(back - before)
		}
		r.DistanceKM = math.Round(r.DistanceKM*1000) / 1000
		schedules = append(schedules, r)
		at = back
	}
	return schedules, cost, ""
}

func (s shift) insert(o *Order, vehicles []truckPlan) string {
	var best *truckPlan
	var chosen truckPlan
	minDelta := math.Inf(1)
	reason := "Нет свободной машины с подходящими параметрами."
	for i := range vehicles {
		v := &vehicles[i]
		if o.Pinned != "" && o.Pinned != v.vehicle.ID {
			continue
		}
		if o.KG > v.vehicle.KG || o.Liters > v.vehicle.Liters {
			reason = capacity
			continue
		}
		if len(v.runs) > 0 && v.runs[0][0].DepotID != o.DepotID {
			reason = warehouse
			continue
		}
		try := func(runs [][]*Order) {
			schedules, cost, why := s.evaluate(v, runs)
			if why != "" {
				reason = why
				return
			}
			if delta := cost - v.cost; delta < minDelta {
				minDelta = delta
				best = v
				chosen = truckPlan{vehicle: v.vehicle, graph: v.graph, runs: runs, cost: cost, schedule: schedules}
			}
		}
		for j, run := range v.runs {
			for k := 0; k <= len(run); k++ {
				candidate := slices.Clone(v.runs)
				candidate[j] = slices.Insert(slices.Clone(run), k, o)
				try(candidate)
			}
		}
		if len(v.runs) < s.MaxRuns {
			for j := 0; j <= len(v.runs); j++ {
				try(slices.Insert(slices.Clone(v.runs), j, []*Order{o}))
			}
		}
	}
	if best == nil {
		return reason
	}
	*best = chosen
	return ""
}

func (b *Board) roadPlan(ctx context.Context, roads Roads, day time.Time, p *Planning, user string) error {
	if b.Depot == nil || !p.valid(b.Departure) {
		return problem.BadRequest.WithDetail("Проверьте время начала и окончания смены, перерыв, тарифы и число рейсов.")
	}
	s := shift{Planning: *p, start: minute(b.Departure), end: minute(p.End), pause: minute(p.Break), resume: minute(p.Break) + p.BreakMin}
	frozen := map[string]bool{}
	for _, t := range b.Trips {
		if t.Started != nil || t.DriverID != "" || len(t.Events) > 0 || t.Dispatcher != user {
			frozen[t.VehicleID] = true
		}
	}
	var pending []*Order
	var points []routing.Point
	index := map[string]int{}
	add := func(id string, l Location) {
		if _, ok := index[id]; !ok {
			index[id] = len(points)
			points = append(points, routing.Point{Lon: l.Lon, Lat: l.Lat})
		}
	}
	for i, o := range b.Orders {
		if o.Canceled || o.Delivered != nil {
			continue
		}
		if t := b.assigned(o.ID); t != nil && frozen[t.VehicleID] {
			continue
		}
		d := b.depot(o.DepotID)
		if d == nil {
			return problem.BadRequest.WithDetail("Проверьте склад заказа " + o.Number + ".")
		}
		add(o.DepotID, *d)
		add(o.ID, o.Point)
		pending = append(pending, &b.Orders[i])
	}
	if len(pending) == 0 {
		return problem.Conflict.WithDetail("Для расчёта нужны заказы без начатых рейсов, назначенного водителя и другого диспетчера.")
	}
	if len(points)*len(points) > routing.MaxMatrixPairs {
		return problem.BadRequest.WithDetail("В расчёте по дорогам доступно до 50 точек вместе со складами.")
	}
	if roads == nil {
		return problem.Unavailable
	}
	profiles, err := roads.Profiles(ctx)
	if err != nil {
		return err
	}
	depart := time.Date(day.Year(), day.Month(), day.Day(), 0, s.start, 0, 0, routing.Moscow)
	matrices := map[string]*graph{}
	var vehicles []truckPlan
	for _, v := range b.Vehicles {
		if v.Offline || frozen[v.ID] {
			continue
		}
		keys := slices.Clone(v.Passes)
		slices.Sort(keys)
		key := fmt.Sprintf("%s/%d/%s", v.Profile, v.KG, strings.Join(keys, ","))
		g := matrices[key]
		if g == nil {
			if len(matrices) >= 8 {
				return problem.BadRequest.WithDetail("За расчёт доступны восемь сочетаний профиля, грузоподъёмности и пропусков. Выведите лишние машины из работы.")
			}
			i := slices.IndexFunc(profiles, func(p routing.Profile) bool { return p.Code == v.Profile })
			if i < 0 || float64(v.KG) > profiles[i].PayloadT*1000 {
				return problem.Conflict.WithDetail("Проверьте профиль " + v.Name + ".")
			}
			profile := profiles[i]
			profile.PayloadT = float64(v.KG) / 1000
			req := routing.MatrixInput{Sources: points, Targets: points, Profile: profile, Depart: depart}
			for _, k := range keys {
				zone, kind, _ := strings.Cut(k, ":")
				req.Passes = append(req.Passes, routing.Pass{Zone: zone, Kind: kind})
			}
			m, e := roads.Matrix(ctx, req)
			if e != nil {
				if ctx.Err() != nil {
					return ctx.Err()
				}
				return problem.Unavailable.WithDetail("Не удалось построить дорожную матрицу для машины «" + v.Name + "». Проверьте точки и повторите расчёт.")
			}
			g = &graph{cells: m.Cells, index: index, blocked: map[int]bool{}}
			for _, x := range m.BlockedSources {
				g.blocked[x.Index] = true
			}
			matrices[key] = g
		}
		vehicles = append(vehicles, truckPlan{vehicle: v, graph: g})
	}
	if len(vehicles) == 0 {
		return problem.Conflict.WithDetail("Нет доступных машин. Рейсы с водителем, другим диспетчером или отметкой выезда сохраняются целиком.")
	}
	slices.SortStableFunc(pending, func(a, b *Order) int {
		if (a.Pinned != "") != (b.Pinned != "") {
			if a.Pinned != "" {
				return -1
			}
			return 1
		}
		return cmp.Or(cmp.Compare(a.Due, b.Due), cmp.Compare(b.KG, a.KG), cmp.Compare(b.Liters, a.Liters))
	})
	b.Unplanned = make(map[string]string)
	for _, o := range pending {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		reason := s.insert(o, vehicles)
		if reason != "" {
			b.Unplanned[o.ID] = reason
		}
	}
	b.Trips = slices.DeleteFunc(b.Trips, func(t Trip) bool { return !frozen[t.VehicleID] })
	for _, v := range vehicles {
		for i, run := range v.runs {
			trip := Trip{ID: fmt.Sprintf("%s/%d/%d", v.vehicle.ID, b.Revision+1, i+1), VehicleID: v.vehicle.ID, DepotID: run[0].DepotID, Dispatcher: user, Schedule: &v.schedule[i]}
			for _, o := range run {
				trip.Stops = append(trip.Stops, o.ID)
			}
			b.Trips = append(b.Trips, trip)
		}
	}
	b.Planning = p
	return nil
}
