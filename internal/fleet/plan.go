// Package fleet ведёт сменные задания и распределяет заказы между автомобилями.
package fleet

import (
	"cmp"
	"fmt"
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
	Liters int `json:"liters"`
}

type Vehicle struct {
	Passes  []string `json:"passes,omitempty"`
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Profile string   `json:"profile"`
	Capacity
	Offline bool `json:"offline"`
}

type Order struct {
	From       string   `json:"from,omitempty"`
	ServiceMin int      `json:"serviceMin,omitempty"`
	DepotID    string   `json:"depotId,omitempty"`
	Pinned     string   `json:"pinned,omitempty"`
	ID         string   `json:"id"`
	Number     string   `json:"number"`
	Point      Location `json:"point"`
	Capacity
	Due       string     `json:"due"`
	Canceled  bool       `json:"canceled"`
	Delivered *time.Time `json:"delivered,omitempty"`
}

type Trip struct {
	ID         string          `json:"id,omitempty"`
	DepotID    string          `json:"depotId,omitempty"`
	Schedule   *Schedule       `json:"schedule,omitempty"`
	DriverID   string          `json:"driverId,omitempty"`
	Assignment string          `json:"assignment,omitempty"`
	Events     []DriverEvent   `json:"events,omitempty"`
	Position   *DriverPosition `json:"position,omitempty"`
	VehicleID  string          `json:"vehicleId"`
	Dispatcher string          `json:"dispatcher"`
	Stops      []string        `json:"stops"`
	Started    *time.Time      `json:"started,omitempty"`
	Finished   *time.Time      `json:"finished,omitempty"`
}

type Day struct {
	Depots    []Depot           `json:"depots,omitempty"`
	Planning  *Planning         `json:"planning,omitempty"`
	Unplanned map[string]string `json:"unplanned,omitempty"`
	Depot     *Location         `json:"depot,omitempty"`
	Departure string            `json:"departure"`
	Orders    []Order           `json:"orders"`
	Trips     []Trip            `json:"trips"`
}

type Member struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Board struct {
	Preview  string    `json:"preview,omitempty"`
	Revision int64     `json:"revision"`
	Vehicles []Vehicle `json:"vehicles"`
	Members  []Member  `json:"members"`
	Drivers  []Member  `json:"drivers"`
	Dates    []string  `json:"dates"`
	Editable bool      `json:"editable"`
	Day
}

type ImportOrder struct {
	Name  string   `json:"name"`
	Point Location `json:"point"`
	Capacity
	Clock      string `json:"clock"`
	From       string `json:"from"`
	ServiceMin int    `json:"serviceMin"`
	DepotID    string `json:"depotId"`
}
type Command struct {
	Orders     []ImportOrder   `json:"orders,omitempty"`
	Preview    string          `json:"preview,omitempty"`
	TripID     string          `json:"tripId,omitempty"`
	Passes     []string        `json:"passes,omitempty"`
	From       string          `json:"from,omitempty"`
	ServiceMin int             `json:"serviceMin,omitempty"`
	DepotID    string          `json:"depotId,omitempty"`
	Planning   *Planning       `json:"planning,omitempty"`
	DriverID   string          `json:"driverId"`
	Assignment string          `json:"assignment"`
	Event      *DriverEvent    `json:"event"`
	Position   *DriverPosition `json:"position"`
	Revision   *int64          `json:"revision"`
	Action     string          `json:"action"`
	ID         string          `json:"id"`
	VehicleID  string          `json:"vehicleId"`
	Dispatcher string          `json:"dispatcher"`
	Name       string          `json:"name"`
	Profile    string          `json:"profile"`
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
	return w.KG > 0 && w.KG <= 80000 && w.Liters > 0 && w.Liters <= 500000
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

func (t Trip) key() string {
	return cmp.Or(t.ID, t.VehicleID)
}

func (d *Day) findTrip(vehicle, id string) *Trip {
	var match *Trip
	for i := range d.Trips {
		t := &d.Trips[i]
		if t.VehicleID != vehicle || (id != "" && t.key() != id) {
			continue
		}
		if match != nil {
			return nil
		}
		match = t
	}
	return match
}

func (d *Day) depot(id string) *Location {
	if id == "" {
		return d.Depot
	}
	for i := range d.Depots {
		if d.Depots[i].ID == id {
			return &d.Depots[i].Location
		}
	}
	return nil
}

func (d *Day) clearSchedule(vehicle string) {
	for i := range d.Trips {
		t := &d.Trips[i]
		if t.Started == nil && (vehicle == "" || t.VehicleID == vehicle) {
			t.Schedule = nil
		}
	}
	d.Unplanned = nil
}

func (d *Day) hasDriver(vehicle string) bool {
	return slices.ContainsFunc(d.Trips, func(t Trip) bool {
		return t.VehicleID == vehicle && t.DriverID != "" && t.Finished == nil
	})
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
			if d.hasDriver(t.VehicleID) {
				return problem.Conflict.WithDetail("Сначала снимите водителя с незавершённых рейсов машины в диспетчерском центре.")
			}
			d.clearSchedule(t.VehicleID)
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
	l.remaining.Liters -= o.Liters
	l.last = o.Point
	l.count++
}

func (l load) fits(o *Order) bool {
	return l.count < 24 && l.remaining.KG >= o.KG && l.remaining.Liters >= o.Liters
}

func (b *Board) available(v Vehicle) load {
	l := load{remaining: v.Capacity, last: *b.Depot}
	if t := b.trip(v.ID); t != nil {
		if t.Started != nil || t.DriverID != "" || t.Schedule != nil || b.findTrip(v.ID, "") == nil || t.DepotID != "" {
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
		d.Trips = append(d.Trips, Trip{ID: ids.NewString(), DepotID: o.DepotID, VehicleID: v, Dispatcher: user, Stops: []string{o.ID}})
		return
	}
	t.Stops = append(t.Stops, o.ID)
}

// Ближайшая последняя остановка по прямой. При равном расстоянии оставляем
// свободной более вместительную машину. Дорожный маршрут проверяют отдельно.
func (b *Board) plan(user string) error {
	pending := make([]*Order, 0, len(b.Orders))
	for i, o := range b.Orders {
		if !o.Canceled && b.assigned(o.ID) == nil {
			if o.DepotID != "" || o.From != "" || o.ServiceMin > 0 || o.Pinned != "" {
				return problem.Conflict.WithDetail("Для нескольких складов, разгрузки или окон доставки выберите расчёт по дорогам.")
			}
			pending = append(pending, &b.Orders[i])
		}
	}
	slices.SortStableFunc(pending, func(a, c *Order) int {
		return cmp.Or(cmp.Compare(a.Due, c.Due), cmp.Compare(c.KG, a.KG), cmp.Compare(c.Liters, a.Liters))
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
			waste := float64(l.remaining.KG-o.KG)/float64(v.KG) + float64(l.remaining.Liters-o.Liters)/float64(v.Liters)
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
	b.Unplanned = nil
	return nil
}

func (b *Board) change(c Command, user, date string, now time.Time) error {
	c.Name = strings.TrimSpace(c.Name)
	c.Point.Label = strings.TrimSpace(c.Point.Label)
	today := now.In(time.FixedZone("MSK", 3*3600)).Format(time.DateOnly)
	t := b.findTrip(c.VehicleID, c.TripID)
	if driver := b.activeDriver(c); driver != "" {
		if !slices.ContainsFunc(b.Drivers, func(m Member) bool { return m.ID == driver }) {
			return problem.Conflict.WithDetail("Водитель больше не участвует в смене. Проверьте назначение.")
		}
		if slices.ContainsFunc(b.Trips, func(other Trip) bool {
			return other.DriverID == driver && other.Started != nil && other.Finished == nil && other.key() != t.key()
		}) {
			return problem.Conflict.WithDetail("Водитель ещё в другом рейсе. Завершите его или измените назначение.")
		}
	}
	o := b.order(c.ID)
	v := b.vehicle(c.VehicleID)
	if date < today && c.Action != "deliver" && c.Action != "transfer" && c.Action != "cancel" && c.Action != "unassign" && c.Action != "availability" && c.Action != "vehicle" && c.Action != "driverEvent" && c.Action != "driverPosition" && c.Action != "assignDriver" {
		return problem.Conflict.WithDetail("Выберите сегодняшний или будущий день.")
	}
	switch c.Action {
	case "assignDriver", "driverEvent", "driverPosition":
		return b.driverChange(t, c, user, now)
	case "vehicle":
		if len(b.Vehicles) >= 200 || !nameOK(c.Name, 80) || !c.valid() || !nameOK(c.Profile, 64) {
			return problem.BadRequest.WithDetail("Проверьте название, параметры и лимит в 200 автомобилей.")
		}
		for _, item := range b.Vehicles {
			if strings.EqualFold(item.Name, c.Name) {
				return problem.Conflict.WithDetail("Машина с таким названием уже есть.")
			}
		}
		if !validPasses(c.Passes) {
			return problem.BadRequest.WithDetail("Проверьте выбранные пропуска.")
		}
		b.Vehicles = append(b.Vehicles, Vehicle{ID: ids.NewString(), Name: c.Name, Profile: c.Profile, Capacity: c.Capacity, Passes: c.Passes})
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
			if trip.DriverID != "" {
				return problem.Conflict.WithDetail("Перед изменением смены снимите назначения водителей.")
			}
		}
		if slices.ContainsFunc(b.Depots, func(d Depot) bool { return d.Lon == c.Point.Lon && d.Lat == c.Point.Lat }) {
			return problem.Conflict.WithDetail("Эти координаты уже заняты дополнительным складом.")
		}
		for _, order := range b.Orders {
			if !order.Canceled && order.Due < c.Clock {
				return problem.Conflict.WithDetail("Есть заказы со сроком раньше выезда.")
			}
		}
		b.Depot, b.Departure = &c.Point, c.Clock
		b.clearSchedule("")
		b.Planning = nil
	case "depot":
		if b.Depot == nil || len(b.Depots) >= 9 || !c.Point.valid() {
			return problem.BadRequest.WithDetail("Укажите адрес дополнительного склада. За смену доступно до десяти складов.")
		}
		for _, p := range append(slices.Clone(b.Depots), Depot{Location: *b.Depot}) {
			if p.Lon == c.Point.Lon && p.Lat == c.Point.Lat {
				return problem.Conflict.WithDetail("Склад по этим координатам уже добавлен.")
			}
		}
		b.Depots = append(b.Depots, Depot{ID: ids.NewString(), Location: c.Point})
	case "importOrders":
		if len(c.Orders) == 0 || len(c.Orders) > 100 {
			return problem.BadRequest.WithDetail("Передайте от 1 до 100 заказов.")
		}
		next := *b
		next.Orders = slices.Clone(b.Orders)
		for i, r := range c.Orders {
			if err := next.change(Command{Action: "order", Name: r.Name, Point: r.Point, Capacity: r.Capacity, Clock: r.Clock, From: r.From, ServiceMin: r.ServiceMin, DepotID: r.DepotID}, user, date, now); err != nil {
				return problem.BadRequest.WithDetail(fmt.Sprintf("Проверьте заказ №%d, склад, окно, вес, объём и уникальность номера. Пакет не сохранён.", i+1))
			}
		}
		b.Orders = next.Orders
	case "order":
		if b.Depot == nil || len(b.Orders) >= 500 || !nameOK(c.Name, 64) || !c.valid() || !c.Point.valid() || !validClock(c.Clock) || c.Clock < b.Departure {
			return problem.BadRequest.WithDetail("Проверьте склад, адрес, груз, срок и лимит в 500 заказов за смену.")
		}
		for _, item := range b.Orders {
			if strings.EqualFold(c.Name, item.Number) {
				return problem.Conflict.WithDetail("Такой номер заказа уже есть в смене.")
			}
		}
		if b.depot(c.DepotID) == nil || c.ServiceMin < 0 || c.ServiceMin > 720 || (c.From != "" && (!validClock(c.From) || c.From > c.Clock)) {
			return problem.BadRequest.WithDetail("Проверьте склад, окно доставки и время разгрузки.")
		}
		b.Orders = append(b.Orders, Order{ID: ids.NewString(), Number: c.Name, Capacity: c.Capacity, Point: c.Point, Due: c.Clock, From: c.From, ServiceMin: c.ServiceMin, DepotID: c.DepotID})
	case "cancel", "unassign", "assign":
		if o == nil || o.Canceled {
			return problem.NotFound
		}
		if err := b.unassign(c.ID); err != nil {
			return err
		}
		o.Pinned = ""
		delete(b.Unplanned, c.ID)
		if c.Action == "cancel" {
			o.Canceled = true
		}
		if c.Action == "assign" {
			if v == nil || v.Offline || o.KG > v.KG || o.Liters > v.Liters {
				return problem.Conflict.WithDetail("Автомобиль недоступен или нет места для заказа.")
			}
			if first := b.trip(v.ID); first != nil && (first.Started != nil || first.DepotID != o.DepotID) {
				return problem.Conflict.WithDetail("Машина уже выехала или закреплена за другим складом.")
			}
			if first := b.trip(v.ID); first != nil && !b.available(*v).fits(o) {
				return problem.Conflict.WithDetail("Нет места в рейсе. Для закрепления машины при новом расчёте используйте «Закрепить».")
			}
			b.appendStop(v.ID, o, user)
			o.Pinned = v.ID
		}
	case "pin":
		if o == nil || o.Canceled || b.assigned(c.ID) != nil || (c.VehicleID != "" && (v == nil || v.Offline || v.KG < o.KG || v.Liters < o.Liters)) {
			return problem.Conflict.WithDetail("Снимите заказ с рейса и выберите подходящую машину.")
		}
		o.Pinned = c.VehicleID
		delete(b.Unplanned, c.ID)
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
		for _, prior := range b.Trips {
			if prior.key() == t.key() {
				break
			}
			if prior.VehicleID == t.VehicleID && prior.Finished == nil {
				return problem.Conflict.WithDetail("Сначала завершите предыдущий рейс этой машины.")
			}
		}
		t.Started = &now
	case "deliver":
		if o == nil || o.Delivered != nil || t == nil || t.Started == nil || !slices.Contains(t.Stops, c.ID) {
			return problem.Conflict.WithDetail("Проверьте заказ и статус рейса.")
		}
		o.Delivered = &now
		if !slices.ContainsFunc(t.Stops, func(id string) bool { return b.order(id).Delivered == nil }) {
			t.Finished = &now
			t.Position = nil
		}
	default:
		return problem.BadRequest
	}
	return nil
}

func (d *Day) activeDriver(c Command) string {
	if c.Action != "start" && c.Action != "assignDriver" {
		return ""
	}
	t := d.findTrip(c.VehicleID, c.TripID)
	if t == nil || t.Finished != nil {
		return ""
	}
	if c.Action == "start" {
		return t.DriverID
	}
	if t.Started != nil {
		return c.DriverID
	}
	return ""
}
