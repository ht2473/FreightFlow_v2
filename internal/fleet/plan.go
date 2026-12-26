// Package fleet ведёт сменные задания и распределяет заказы между автомобилями.
package fleet

import (
	"cmp"
	"math"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"freightflow/internal/platform/ids"
	"freightflow/internal/platform/problem"
)

type Location struct {
	Label string  `json:"label"`
	Lon   float64 `json:"lon"`
	Lat   float64 `json:"lat"`
}

type Capacity struct {
	KG     int `json:"kg"`
	Litres int `json:"litres"`
}

type Vehicle struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Profile string `json:"profile"`
	Capacity
	Offline bool `json:"offline"`
}

type Order struct {
	ID     string   `json:"id"`
	Number string   `json:"number"`
	Point  Location `json:"point"`
	Capacity
	Due       string     `json:"due"`
	Cancelled bool       `json:"cancelled"`
	Delivered *time.Time `json:"delivered,omitempty"`
}

type Trip struct {
	VehicleID  string     `json:"vehicleId"`
	Dispatcher string     `json:"dispatcher"`
	Stops      []string   `json:"stops"`
	Started    *time.Time `json:"started,omitempty"`
	Finished   *time.Time `json:"finished,omitempty"`
}

type Day struct {
	Depot     *Location `json:"depot,omitempty"`
	Departure string    `json:"departure"`
	Orders    []Order   `json:"orders"`
	Trips     []Trip    `json:"trips"`
}

type Member struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Board struct {
	Revision int64     `json:"revision"`
	Vehicles []Vehicle `json:"vehicles"`
	Members  []Member  `json:"members"`
	Dates    []string  `json:"dates"`
	Editable bool      `json:"editable"`
	Day
}

type Command struct {
	Revision   *int64 `json:"revision"`
	Action     string `json:"action"`
	ID         string `json:"id"`
	VehicleID  string `json:"vehicleId"`
	Dispatcher string `json:"dispatcher"`
	Name       string `json:"name"`
	Profile    string `json:"profile"`
	Capacity
	Point Location `json:"point"`
	Clock string   `json:"clock"`
}

func (l Location) valid() bool {
	return nameOK(l.Label, 300) && l.Lon >= 36.3 && l.Lon <= 39 && l.Lat >= 54.9 && l.Lat <= 56.55
}

func nameOK(name string, limit int) bool {
	return strings.TrimSpace(name) != "" && !strings.ContainsRune(name, 0) && utf8.RuneCountInString(name) <= limit
}

func validClock(s string) bool {
	t, err := time.Parse("15:04", s)
	return err == nil && t.Format("15:04") == s
}

func (w Capacity) valid() bool {
	return w.KG > 0 && w.KG <= 80000 && w.Litres > 0 && w.Litres <= 500000
}

func (b *Board) vehicle(id string) *Vehicle {
	for i := range b.Vehicles {
		if b.Vehicles[i].ID == id {
			return &b.Vehicles[i]
		}
	}
	return nil
}

func (d *Day) order(id string) *Order {
	for i := range d.Orders {
		if d.Orders[i].ID == id {
			return &d.Orders[i]
		}
	}
	return nil
}

func (d *Day) trip(vehicle string) *Trip {
	for i := range d.Trips {
		if d.Trips[i].VehicleID == vehicle {
			return &d.Trips[i]
		}
	}
	return nil
}

func (d *Day) assigned(order string) *Trip {
	for i := range d.Trips {
		if slices.Contains(d.Trips[i].Stops, order) {
			return &d.Trips[i]
		}
	}
	return nil
}

func (d *Day) unassign(id string) error {
	for i, t := range d.Trips {
		if j := slices.Index(t.Stops, id); j >= 0 {
			if t.Started != nil {
				return problem.Conflict.WithDetail("После выезда состав рейса менять нельзя.")
			}
			if len(t.Stops) == 1 {
				d.Trips = slices.Delete(d.Trips, i, i+1)
			} else {
				d.Trips[i].Stops = slices.Delete(t.Stops, j, j+1)
			}
			break
		}
	}
	return nil
}

type load struct {
	remaining Capacity
	last      Location
	count     int
}

func (l *load) add(o *Order) {
	l.remaining.KG -= o.KG
	l.remaining.Litres -= o.Litres
	l.last = o.Point
	l.count++
}

func (l load) fits(o *Order) bool {
	return l.count < 24 && l.remaining.KG >= o.KG && l.remaining.Litres >= o.Litres
}

func (b *Board) available(v Vehicle) load {
	l := load{remaining: v.Capacity, last: *b.Depot}
	if t := b.trip(v.ID); t != nil {
		if t.Started != nil {
			return load{}
		}
		for _, id := range t.Stops {
			l.add(b.order(id))
		}
	}
	return l
}

func (d *Day) appendStop(v string, o *Order, user string) {
	t := d.trip(v)
	if t == nil {
		d.Trips = append(d.Trips, Trip{VehicleID: v, Dispatcher: user, Stops: []string{o.ID}})
		return
	}
	t.Stops = append(t.Stops, o.ID)
}

// Ближайшая последняя остановка по прямой. При равном расстоянии оставляем
// свободной более вместительную машину. Дорожный маршрут проверяют отдельно.
func (b *Board) plan(user string) error {
	pending := make([]*Order, 0, len(b.Orders))
	for i, o := range b.Orders {
		if !o.Cancelled && b.assigned(o.ID) == nil {
			pending = append(pending, &b.Orders[i])
		}
	}
	slices.SortStableFunc(pending, func(a, c *Order) int {
		return cmp.Or(cmp.Compare(a.Due, c.Due), cmp.Compare(c.KG, a.KG), cmp.Compare(c.Litres, a.Litres))
	})
	loads := make(map[string]load)
	for _, v := range b.Vehicles {
		if !v.Offline {
			loads[v.ID] = b.available(v)
		}
	}
	count := 0
	for _, o := range pending {
		best := ""
		minDistance, minWaste := math.Inf(1), math.Inf(1)
		for _, v := range b.Vehicles {
			l := loads[v.ID]
			if !l.fits(o) {
				continue
			}
			distance := math.Hypot((l.last.Lon-o.Point.Lon)*math.Cos(o.Point.Lat*math.Pi/180), l.last.Lat-o.Point.Lat)
			waste := float64(l.remaining.KG-o.KG)/float64(v.KG) + float64(l.remaining.Litres-o.Litres)/float64(v.Litres)
			if distance < minDistance || (distance == minDistance && waste < minWaste) {
				best, minDistance, minWaste = v.ID, distance, waste
			}
		}
		if best != "" {
			l := loads[best]
			l.add(o)
			loads[best] = l
			b.appendStop(best, o, user)
			count++
		}
	}
	if count == 0 {
		return problem.Conflict.WithDetail("Нет подходящей машины. Проверьте вес, объём, число остановок и доступность транспорта.")
	}
	return nil
}

func (b *Board) change(c Command, user, date string, now time.Time) error {
	c.Name = strings.TrimSpace(c.Name)
	c.Point.Label = strings.TrimSpace(c.Point.Label)
	today := now.In(time.FixedZone("MSK", 3*3600)).Format(time.DateOnly)
	t := b.trip(c.VehicleID)
	o := b.order(c.ID)
	v := b.vehicle(c.VehicleID)
	if date < today && c.Action != "deliver" && c.Action != "transfer" && c.Action != "cancel" && c.Action != "unassign" && c.Action != "availability" && c.Action != "vehicle" {
		return problem.Conflict.WithDetail("Выберите сегодняшний или будущий день.")
	}
	switch c.Action {
	case "vehicle":
		if len(b.Vehicles) >= 200 || !nameOK(c.Name, 80) || !c.Capacity.valid() || !nameOK(c.Profile, 64) {
			return problem.BadRequest.WithDetail("Проверьте название, параметры и лимит в 200 автомобилей.")
		}
		for _, item := range b.Vehicles {
			if strings.EqualFold(item.Name, c.Name) {
				return problem.Conflict.WithDetail("Машина с таким названием уже есть.")
			}
		}
		b.Vehicles = append(b.Vehicles, Vehicle{ID: ids.NewString(), Name: c.Name, Profile: c.Profile, Capacity: c.Capacity})
	case "availability":
		if v == nil {
			return problem.NotFound
		}
		v.Offline = !v.Offline
	case "shift":
		if !validClock(c.Clock) || !c.Point.valid() {
			return problem.BadRequest.WithDetail("Укажите склад в пределах карты и время выезда.")
		}
		for _, trip := range b.Trips {
			if trip.Started != nil {
				return problem.Conflict.WithDetail("Смена уже началась.")
			}
		}
		for _, order := range b.Orders {
			if !order.Cancelled && order.Due < c.Clock {
				return problem.Conflict.WithDetail("Есть заказы со сроком раньше выезда.")
			}
		}
		b.Depot, b.Departure = &c.Point, c.Clock
	case "order":
		if b.Depot == nil || len(b.Orders) >= 500 || !nameOK(c.Name, 64) || !c.Capacity.valid() || !c.Point.valid() || !validClock(c.Clock) || c.Clock < b.Departure {
			return problem.BadRequest.WithDetail("Проверьте склад, адрес, груз, срок и лимит в 500 заказов за смену.")
		}
		for _, item := range b.Orders {
			if strings.EqualFold(c.Name, item.Number) {
				return problem.Conflict.WithDetail("Такой номер заказа уже есть в смене.")
			}
		}
		b.Orders = append(b.Orders, Order{ID: ids.NewString(), Number: c.Name, Capacity: c.Capacity, Point: c.Point, Due: c.Clock})
	case "cancel", "unassign", "assign":
		if o == nil || o.Cancelled {
			return problem.NotFound
		}
		if err := b.unassign(c.ID); err != nil {
			return err
		}
		if c.Action == "cancel" {
			o.Cancelled = true
		}
		if c.Action == "assign" {
			if v == nil || v.Offline || !b.available(*v).fits(o) {
				return problem.Conflict.WithDetail("Автомобиль недоступен или нет места для заказа.")
			}
			b.appendStop(v.ID, o, user)
		}
	case "plan":
		if b.Depot == nil {
			return problem.BadRequest.WithDetail("Сначала укажите склад.")
		}
		return b.plan(user)
	case "transfer":
		if t == nil || t.Finished != nil || !slices.ContainsFunc(b.Members, func(m Member) bool { return m.ID == c.Dispatcher }) {
			return problem.BadRequest
		}
		t.Dispatcher = c.Dispatcher
	case "start":
		if t == nil || t.Started != nil || date != today || v == nil || v.Offline {
			return problem.Conflict.WithDetail("Проверьте дату смены и статус автомобиля.")
		}
		t.Started = &now
	case "deliver":
		if o == nil || o.Delivered != nil || t == nil || t.Started == nil || !slices.Contains(t.Stops, c.ID) {
			return problem.Conflict.WithDetail("Проверьте заказ и статус рейса.")
		}
		o.Delivered = &now
		if !slices.ContainsFunc(t.Stops, func(id string) bool { return b.order(id).Delivered == nil }) {
			t.Finished = &now
		}
	default:
		return problem.BadRequest
	}
	return nil
}
