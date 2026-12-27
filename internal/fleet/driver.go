package fleet

import (
	"slices"
	"time"

	"github.com/google/uuid"

	"freightflow/internal/platform/ids"
	"freightflow/internal/platform/problem"
)

// В журнале остаются статусы, а у рейса хранится только последняя переданная точка.
type DriverEvent struct {
	ID       string    `json:"id"`
	OrderID  string    `json:"orderId"`
	Kind     string    `json:"kind"`
	At       time.Time `json:"at"`
	DriverID string    `json:"driverId,omitempty"`
	Reason   string    `json:"reason,omitempty"`
}

type DriverPosition struct {
	Lon      float64   `json:"lon"`
	Lat      float64   `json:"lat"`
	Accuracy float64   `json:"accuracy"`
	At       time.Time `json:"at"`
}

func (b *Board) driverChange(t *Trip, c Command, user string, now time.Time) error {
	if t == nil || t.VehicleID != c.VehicleID || t.key() != c.TripID {
		return problem.Conflict.WithDetail("Рейс изменился. Откройте смену заново.")
	}
	if c.Action == "assignDriver" {
		if t.Finished != nil || c.DriverID == t.DriverID {
			return problem.Conflict.WithDetail("Проверьте назначение водителя и состояние рейса.")
		}
		if c.DriverID != "" && !slices.ContainsFunc(b.Drivers, func(m Member) bool { return m.ID == c.DriverID }) {
			return problem.BadRequest.WithDetail("Выберите действующего участника команды.")
		}
		// Новый идентификатор нужен и при повторном назначении того же водителя.
		t.DriverID, t.Position, t.Assignment = c.DriverID, nil, ""
		if t.DriverID != "" {
			t.Assignment = ids.NewString()
		}
		return nil
	}
	if user == "" || t.DriverID != user || !slices.ContainsFunc(b.Drivers, func(m Member) bool { return m.ID == user }) {
		return problem.Forbidden
	}
	if c.Assignment == "" || t.Assignment != c.Assignment || t.Started == nil {
		return problem.Conflict.WithDetail("Назначение изменилось или выезд ещё не подтверждён.")
	}
	if c.Action == "driverPosition" {
		if t.Finished != nil {
			return problem.Conflict.WithDetail("Рейс завершён.")
		}
		if p := c.Position; p != nil {
			if !(Location{Label: "Точка водителя", Lon: p.Lon, Lat: p.Lat}).valid() {
				return problem.BadRequest.WithDetail("Точка находится за пределами карты Московской агломерации.")
			}
			if p.Accuracy <= 0 || p.Accuracy > 2000 ||
				p.At.Before(now.Add(-2*time.Minute)) || p.At.After(now.Add(time.Minute)) || (t.Position != nil && !p.At.After(t.Position.At)) {
				return problem.BadRequest.WithDetail("Координаты устарели или точность хуже 2 км. Определите положение повторно.")
			}
		}
		t.Position = c.Position
		return nil
	}
	if c.Event == nil {
		return problem.BadRequest
	}
	e := *c.Event
	id, err := uuid.Parse(e.ID)
	if err != nil || id == uuid.Nil || id.String() != e.ID || !slices.Contains(t.Stops, e.OrderID) {
		return problem.BadRequest.WithDetail("Проверьте номер отметки и заказ.")
	}
	e.DriverID = user
	last := ""
	count := 0
	for _, past := range t.Events {
		if past.ID == e.ID {
			if past.DriverID == e.DriverID && past.Kind == e.Kind && past.OrderID == e.OrderID && past.At.Equal(e.At) && past.Reason == e.Reason {
				return nil
			}
			return problem.Conflict.WithDetail("Номер отметки уже использован.")
		}
		if past.OrderID != e.OrderID {
			continue
		}
		if e.At.Before(past.At) {
			return problem.Conflict.WithDetail("У заказа появилась более поздняя отметка. Проверьте историю.")
		}
		last = past.Kind
		count++
	}
	o := b.order(e.OrderID)
	if t.Finished != nil || o == nil || o.Delivered != nil || o.Canceled {
		return problem.Conflict.WithDetail("Заказ уже закрыт или отменён. Проверьте историю.")
	}
	if e.At.Before(*t.Started) || e.At.After(now.Add(time.Minute)) {
		return problem.BadRequest.WithDetail("Сверьте время на устройстве с временем выезда.")
	}
	if e.Kind != "issue" && e.Reason != "" {
		return problem.BadRequest
	}
	switch e.Kind {
	case "arrived":
		if last != "" && last != "issue" {
			return problem.Conflict.WithDetail("Прибытие уже отмечено.")
		}
	case "unloading":
		if last != "arrived" {
			return problem.Conflict.WithDetail("Сначала отметьте прибытие.")
		}
	case "issue":
		switch e.Reason {
		case "closed", "absent", "traffic", "vehicle", "rejected":
		default:
			return problem.BadRequest.WithDetail("Укажите причину задержки.")
		}
	case "delivered":
		if last != "arrived" && last != "unloading" {
			return problem.Conflict.WithDetail("Сначала отметьте прибытие или снимите проблему повторным прибытием.")
		}
		o.Delivered = &e.At
		end := e.At
		completed := true
		for _, orderID := range t.Stops {
			stop := b.order(orderID)
			if stop == nil || stop.Delivered == nil {
				completed = false
				break
			}
			if stop.Delivered.After(end) {
				end = *stop.Delivered
			}
		}
		if completed {
			t.Finished = &end
			t.Position = nil
		}
	default:
		return problem.BadRequest
	}
	// После повторных неудачных попыток оставляем возможность завершить доставку.
	if count >= 12 && (e.Kind == "issue" || e.Kind == "unloading") {
		return problem.Conflict.WithDetail("Для этого заказа слишком много отметок. Свяжитесь с диспетчером.")
	}
	t.Events = append(t.Events, e)
	return nil
}
