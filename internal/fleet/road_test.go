package fleet

import (
	"context"
	"testing"
	"time"

	"freightflow/internal/routing"
)

type fakeRoads struct {
	calls      int
	restricted bool
	last       routing.MatrixInput
}

func (f *fakeRoads) Profiles(context.Context) ([]routing.Profile, error) {
	return []routing.Profile{{Code: "truck", PayloadT: 3}}, nil
}

func (f *fakeRoads) Matrix(_ context.Context, req routing.MatrixInput) (routing.MatrixOutput, error) {
	f.calls++
	f.last = req
	m := routing.MatrixOutput{Cells: make([][]routing.Cell, len(req.Sources))}
	for i := range req.Sources {
		for range req.Targets {
			m.Cells[i] = append(m.Cells[i], routing.Cell{Time: 600, Length: 5, Reachable: true})
		}
	}
	if f.restricted {
		m.BlockedSources = []routing.BlockedPoint{{Index: 1}}
	}
	return m, nil
}

func TestRoadDispatch(t *testing.T) {
	b := Board{Day: Day{Depot: &Location{Label: "Центр"}, Depots: []Depot{{ID: "west", Location: Location{Label: "Запад"}}}, Departure: "09:00", Orders: []Order{
		{ID: "1", Pinned: "A", From: "09:30", Due: "09:40", ServiceMin: 15, Capacity: Capacity{900, 2000}},
		{ID: "2", Pinned: "A", Due: "12:00", ServiceMin: 5, Capacity: Capacity{900, 2000}},
		{ID: "3", DepotID: "west", Due: "11:00", Capacity: Capacity{800, 2000}},
		{ID: "4", Due: "09:01", Capacity: Capacity{100, 200}},
		{ID: "5", Due: "10:00", Capacity: Capacity{4000, 200}},
	}}, Vehicles: []Vehicle{
		{ID: "A", Profile: "truck", Capacity: Capacity{1000, 2500}, Passes: []string{"ttk:day"}},
		{ID: "B", Profile: "truck", Capacity: Capacity{1000, 2500}, Passes: []string{"ttk:day"}},
	}}
	roads := &fakeRoads{}
	options := &Planning{End: "17:30", Break: "09:50", BreakMin: 30, ReloadMin: 15, MaxRuns: 2, PerKm: 20, PerHour: 60}
	err := b.roadPlan(t.Context(), roads, time.Now(), options, "owner")
	if err != nil {
		t.Fatal(err)
	}
	if len(b.Trips) != 3 || b.Trips[2].DepotID != "west" || b.Trips[2].VehicleID != "B" || len(b.Unplanned) != 2 || b.Unplanned["5"] != capacity {
		t.Fatalf("Рейсы %+v, остаток %+v", b.Trips, b.Unplanned)
	}
	if roads.calls != 1 || roads.last.Profile.PayloadT != 1 || len(roads.last.Passes) != 1 || roads.last.Passes[0].Zone != "ttk" {
		t.Fatalf("Не переиспользован профиль %+v", roads)
	}
	first, second := b.Trips[0].Schedule, b.Trips[1].Schedule
	if first.Stops[0].Arrival != "09:30" || first.Stops[0].Departure != "09:45" || first.ReturnAt != "10:25" || first.Cost != 285 || second.Departure != "10:40" || second.ReturnAt != "11:05" || second.Cost != 240 {
		t.Fatalf("План %+v, %+v", first, second)
	}
	now := time.Now()
	today := now.In(routing.Moscow).Format(time.DateOnly)
	cmd := Command{Action: "start", VehicleID: "A"}
	if b.change(cmd, "owner", today, now) == nil {
		t.Fatal("Не указан номер рейса")
	}
	cmd.TripID = b.Trips[1].ID
	if b.change(cmd, "owner", today, now) == nil {
		t.Fatal("Нарушена очередь выезда")
	}
	cmd.TripID = b.Trips[0].ID
	if err := b.change(cmd, "owner", today, now); err != nil {
		t.Fatal(err)
	}
	if err := b.change(Command{Action: "deliver", VehicleID: "A", TripID: cmd.TripID, ID: "1"}, "owner", today, now); err != nil {
		t.Fatal(err)
	}
	cmd.TripID = b.Trips[1].ID
	if err := b.change(cmd, "owner", today, now); err != nil {
		t.Fatal(err)
	}
}

func TestRoadPlanPreservesAssignedDriver(t *testing.T) {
	b := Board{
		Day: Day{Departure: "10:00", Depot: &Location{}, Orders: []Order{
			{ID: "x", Due: "12:00", Capacity: Capacity{1, 1}},
			{ID: "y", Due: "12:00", Capacity: Capacity{1, 1}},
		}, Trips: []Trip{{VehicleID: "a", DriverID: "driver", Dispatcher: "owner", Stops: []string{"x"}}}},
		Vehicles: []Vehicle{{ID: "a", Profile: "truck", Capacity: Capacity{100, 100}}, {ID: "b", Profile: "truck", Capacity: Capacity{100, 100}}},
	}
	opt := &Planning{End: "13:00", MaxRuns: 1}
	if err := b.roadPlan(t.Context(), &fakeRoads{restricted: true}, time.Now(), opt, "owner"); err != nil {
		t.Fatal(err)
	}
	if len(b.Trips) != 1 || b.Trips[0].DriverID != "driver" || b.Unplanned["y"] != restricted {
		t.Fatalf("План %+v", b)
	}
	opt.End = "10:15"
	if err := b.roadPlan(t.Context(), &fakeRoads{}, time.Now(), opt, "owner"); err != nil {
		t.Fatal(err)
	}
	if b.Unplanned["y"] != overtime {
		t.Fatal(b.Unplanned)
	}
}

func TestRoadOptions(t *testing.T) {
	if validPasses([]string{"mkad:day", "mkad:day"}) || validPasses([]string{"fake"}) || !validPasses([]string{"sk:day", "mkad:night"}) {
		t.Fatal("Проверка пропусков")
	}
	opts := Planning{End: "18:00", Break: "17:50", BreakMin: 11, MaxRuns: 1}
	if opts.valid("08:00") {
		t.Fatal("Перерыв после конца смены")
	}
	opts.BreakMin = 10
	if !opts.valid("08:00") {
		t.Fatal("Перерыв до конца смены")
	}
}

func TestDriverAndDispatchState(t *testing.T) {
	now := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	b := Board{
		Day: Day{
			Depot: &Location{Label: "Центр", Lon: 37.5, Lat: 55.7}, Departure: "09:00", Orders: []Order{{ID: "1"}, {ID: "2"}, {ID: "3", Due: "16:00", Capacity: Capacity{1, 1}}},
			Trips: []Trip{{ID: "t1", VehicleID: "A", DriverID: "d", Stops: []string{"1"}}, {ID: "t2", VehicleID: "B", DriverID: "d", Stops: []string{"2"}}},
		},
		Members:  []Member{{ID: "d"}},
		Vehicles: []Vehicle{{ID: "A", Capacity: Capacity{10, 10}}, {ID: "B", Capacity: Capacity{10, 10}}},
	}
	do := func(c Command, ok bool) {
		t.Helper()
		if err := b.change(c, "owner", "2026-12-22", now); (err == nil) != ok {
			t.Fatalf("%s, ошибка %v", c.Action, err)
		}
	}
	do(Command{Action: "plan"}, false)
	do(Command{Action: "unassign", ID: "1"}, false)
	do(Command{Action: "cancel", ID: "2"}, false)
	do(Command{Action: "shift", Clock: "08:00", Point: *b.Depot}, false)
	do(Command{Action: "start", TripID: "t1", VehicleID: "A"}, true)
	do(Command{Action: "start", TripID: "t2", VehicleID: "B"}, false)
	b.Trips[0].Position = &DriverPosition{Lon: 37.6, Lat: 55.75, At: now}
	do(Command{Action: "deliver", VehicleID: "A", TripID: "t1", ID: "1"}, true)
	if b.Trips[0].Position != nil {
		t.Fatal("Геопозиция осталась в закрытом рейсе")
	}
	do(Command{Action: "start", TripID: "t2", VehicleID: "B"}, true)
}
