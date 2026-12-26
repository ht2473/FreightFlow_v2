package fleet

import (
	"testing"
	"time"
)

func TestFleetAllocation(t *testing.T) {
	b := Board{Day: Day{Depot: &Location{Lon: 37.5, Lat: 55.7}, Departure: "09:00", Orders: []Order{
		{ID: "1", Capacity: Capacity{900, 2000}, Due: "13:00"},
		{ID: "2", Capacity: Capacity{1000, 2500}, Due: "10:00"},
		{ID: "3", Capacity: Capacity{3000, 3500}, Due: "12:00"},
		{ID: "4", Capacity: Capacity{100, 5500}, Due: "11:00"},
	}}, Vehicles: []Vehicle{
		{ID: "A", Capacity: Capacity{1300, 3000}},
		{ID: "B", Capacity: Capacity{1800, 3900}},
		{ID: "C", Capacity: Capacity{8000, 8000}, Offline: true},
	}}
	if err := b.plan("owner"); err != nil {
		t.Fatal(err)
	}
	if len(b.Trips) != 2 || b.assigned("2").VehicleID != "A" || b.assigned("1").VehicleID != "B" || b.assigned("3") != nil || b.assigned("4") != nil {
		t.Fatalf("Распределение %+v", b.Trips)
	}
	if err := b.plan("owner"); err == nil {
		t.Fatal("Повторное назначение")
	}
	now := time.Date(2026, 12, 26, 21, 15, 0, 0, time.UTC)
	do := func(action string, want bool) {
		t.Helper()
		err := b.change(Command{Action: action, VehicleID: "A", ID: "2"}, "owner", "2026-12-27", now)
		if (err == nil) != want {
			t.Fatalf("%s, ошибка %v", action, err)
		}
	}
	do("deliver", false)
	do("start", true)
	do("cancel", false)
	do("start", false)
	do("deliver", true)
	do("deliver", false)
	if b.trip("A").Finished == nil || b.order("2").Delivered == nil {
		t.Fatal("Рейс не завершён")
	}
}

func TestFleetBoundaries(t *testing.T) {
	b := Board{Day: Day{Depot: &Location{}, Orders: []Order{{ID: "first", Capacity: Capacity{1, 1}}}, Trips: []Trip{{VehicleID: "A", Stops: []string{"first"}}}}, Vehicles: []Vehicle{{ID: "A", Capacity: Capacity{1, 1}}}}
	l := b.available(b.Vehicles[0])
	if l.fits(&Order{Capacity: Capacity{1, 1}}) || validClock("24:00") || (Capacity{-1, 1}).valid() || (Location{"Вне карты", 20, 45}).valid() {
		t.Fatal("Нарушение ограничений")
	}
	if err := b.unassign("first"); err != nil || len(b.Trips) != 0 {
		t.Fatal("Пустой рейс не удалён")
	}
}
