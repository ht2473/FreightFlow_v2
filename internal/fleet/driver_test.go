package fleet

import (
	"testing"
	"time"

	"freightflow/internal/platform/ids"
)

func TestDriverAssignmentAndProof(t *testing.T) {
	now := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	started := now.Add(-time.Hour)
	b := Board{Members: []Member{{ID: "d"}, {ID: "second"}}, Day: Day{
		Orders: []Order{{ID: "one"}, {ID: "other"}},
		Trips:  []Trip{{ID: "trip", VehicleID: "vehicle", Started: &started, Stops: []string{"one"}}, {ID: "trip2", VehicleID: "vehicle", Stops: []string{"other"}}},
	}}
	c := Command{Action: "assignDriver", VehicleID: "vehicle", TripID: "trip", DriverID: "outsider"}
	apply := func(user string, ok bool) {
		t.Helper()
		err := b.change(c, user, "2026-12-22", now)
		if (err == nil) != ok {
			t.Fatalf("%s от %s: %v, ожидали успех %t", c.Action, user, err, ok)
		}
	}
	apply("d", false)
	c.DriverID = "d"
	apply("second", true)
	trip := &b.Trips[0]
	c.Assignment = trip.Assignment
	c.Action = "driverPosition"
	c.Position = &DriverPosition{Lon: 37.5, Lat: 55.7, Accuracy: 50, At: now.Add(-time.Hour)}
	apply("d", false)
	c.Position.At = now
	apply("second", false)
	apply("d", true)
	if trip.Position == nil {
		t.Fatal("Нет позиции")
	}
	c.Action = "assignDriver"
	c.DriverID = "second"
	apply("d", true)
	if trip.Position != nil {
		t.Fatal("Сохранена позиция прежнего водителя")
	}
	c.DriverID = "d"
	apply("second", true)
	c.Action = "driverEvent"
	c.Event = &DriverEvent{ID: ids.NewString(), Kind: "arrived", OrderID: "one", At: now.Add(-15 * time.Minute)}
	apply("d", false)
	c.Assignment = trip.Assignment
	apply("second", false)
	c.Event.OrderID = "other"
	apply("d", false)
	c.Event.OrderID = "one"
	c.Event.Kind = "delivered"
	apply("d", false)
	c.Event.Kind = "arrived"
	apply("d", true)
	apply("d", true)
	if len(trip.Events) != 1 {
		t.Fatal("Повторная доставка создала дубликат")
	}
	c.Event.Kind = "unloading"
	apply("d", false)
	c.Event.ID = ids.NewString()
	c.Event.At = now.Add(-20 * time.Minute)
	apply("d", false)
	c.Event.At = now.Add(-10 * time.Minute)
	apply("d", true)
	c.Event.ID = ids.NewString()
	c.Event.Kind = "issue"
	apply("d", false)
	c.Event.Reason = "rejected"
	apply("d", true)
	c.Event.ID = ids.NewString()
	c.Event.Kind = "arrived"
	c.Event.Reason = ""
	apply("d", true)
	c.Event.ID = ids.NewString()
	c.Event.Kind = "delivered"
	c.Event.At = now.Add(-time.Minute)
	apply("d", true)
	apply("d", true)
	if trip.Finished == nil || !trip.Finished.Equal(c.Event.At) || b.Orders[0].Delivered == nil || b.Trips[1].Finished != nil || b.Orders[1].Delivered != nil {
		t.Fatal("Неверное время или состав завершённого рейса")
	}
}
