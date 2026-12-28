package fleet

import (
	"context"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"freightflow/internal/identity"
	"freightflow/internal/platform/problem"
)

type Assignment struct {
	Space        uuid.UUID `json:"space"`
	Organization string    `json:"organization"`
	Name         string    `json:"name"`
	Date         string    `json:"date"`
	Trips        int       `json:"trips"`
	Active       int       `json:"active"`
}

func canDrive(p identity.Principal) bool {
	return !p.ReadOnly && p.TokenID == nil && p.Has(identity.PermFleetDrive)
}

func (s Service) Assignments(ctx context.Context, p identity.Principal) ([]Assignment, error) {
	if !canDrive(p) {
		return nil, problem.Forbidden
	}
	rows, err := s.Pool.Query(ctx, `SELECT w.id, o.name, w.name, to_char(d.service_date,'YYYY-MM-DD'),
    count(*), count(*) FILTER (WHERE NOT (t ? 'finished')) AS active
    FROM team.member m JOIN team.space w ON w.id=m.space_id
    JOIN team.organization o ON o.id=w.organization_id
    JOIN team.dispatch d ON d.space_id=w.id
    CROSS JOIN LATERAL jsonb_array_elements(d.manifest->'trips') t
    WHERE m.user_id=$1 AND d.manifest @> jsonb_build_object('trips',jsonb_build_array(jsonb_build_object('driverId',$2::text)))
      AND t->>'driverId'=$2 AND t->>'assignment'<>''
    GROUP BY w.id,o.name,d.service_date
    ORDER BY bool_or(t ? 'started' AND NOT (t ? 'finished')) DESC,
      bool_or(NOT (t ? 'finished')) DESC,
      CASE WHEN bool_or(NOT (t ? 'finished')) THEN abs(d.service_date - (now() AT TIME ZONE 'Europe/Moscow')::date) END,
      d.service_date DESC,o.name,w.name,w.id`, p.UserID, p.UserID.String())
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Assignment])
}

func (s Service) Driver(ctx context.Context, p identity.Principal, space uuid.UUID, date string, c *Command) (Board, error) {
	if !canDrive(p) || (c != nil && c.Action != "driverEvent" && c.Action != "driverPosition") {
		return Board{}, problem.Forbidden
	}
	return s.dispatch(ctx, p, space, date, c, true)
}

// Проверяем назначение до сверки ревизии, чтобы посторонний не мог определить состояние рейса.
func (b *Board) assignedTo(user string, c *Command) bool {
	return slices.ContainsFunc(b.Trips, func(t Trip) bool {
		return t.DriverID == user && t.Assignment != "" && (c == nil || t.key() == c.TripID && t.VehicleID == c.VehicleID)
	})
}

// Фильтруем только ответ. Изменения записываются вместе с остальными рейсами смены.
func (b *Board) driverBoard(user, date string) Board {
	out := Board{
		Revision: b.Revision, Editable: true, Dates: []string{date},
		Vehicles: []Vehicle{}, Members: []Member{}, Drivers: []Member{},
		Day: Day{Departure: b.Departure, Orders: []Order{}, Trips: []Trip{}},
	}
	orders, vehicles, depots, dispatchers := map[string]bool{}, map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, t := range b.Trips {
		if t.DriverID != user || t.Assignment == "" {
			continue
		}
		vehicles[t.VehicleID], depots[t.DepotID], dispatchers[t.Dispatcher] = true, true, true
		for _, id := range t.Stops {
			orders[id] = true
		}
		t.Events = slices.Clone(t.Events)
		for i := range t.Events {
			if t.Events[i].DriverID != user {
				t.Events[i].DriverID = ""
			}
		}
		out.Trips = append(out.Trips, t)
	}
	if depots[""] {
		out.Depot = b.Depot
	}
	for _, d := range b.Depots {
		if depots[d.ID] {
			out.Depots = append(out.Depots, d)
		}
	}
	for _, v := range b.Vehicles {
		if vehicles[v.ID] {
			out.Vehicles = append(out.Vehicles, v)
		}
	}
	for _, o := range b.Orders {
		if orders[o.ID] {
			o.Pinned = ""
			out.Orders = append(out.Orders, o)
		}
	}
	for _, m := range b.Members {
		if dispatchers[m.ID] {
			out.Members = append(out.Members, m)
		}
	}
	return out
}
