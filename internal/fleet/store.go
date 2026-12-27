package fleet

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"freightflow/internal/identity"
	"freightflow/internal/platform/db"
	"freightflow/internal/platform/problem"
)

type ChangeHook func(context.Context, pgx.Tx, uuid.UUID, string, int64, string) error

type Service struct {
	Changed ChangeHook
	Roads   Roads
	Pool    *pgxpool.Pool
	Audit   *identity.Service
}

func (s Service) Dispatch(ctx context.Context, p identity.Principal, space uuid.UUID, date string, c *Command) (Board, error) {
	if p.ReadOnly || !p.Has(identity.PermFleetManage) {
		return Board{}, problem.Forbidden
	}
	return s.dispatch(ctx, p, space, date, c, false)
}

func (s Service) dispatch(ctx context.Context, p identity.Principal, space uuid.UUID, date string, c *Command, driver bool) (Board, error) {
	var board Board
	day, err := time.Parse(time.DateOnly, date)
	if err != nil || day.Year() < 2000 || day.Year() > 2100 {
		return board, problem.BadRequest
	}
	// Матрицы считаем без блокировки команды. Перед публикацией ещё раз
	// проверяем право редактирования и версию смены под блокировкой.
	var calculated *Day
	if c != nil && (c.Action == "previewRoadPlan" || c.Action == "roadPlan") {
		if !p.Has(identity.PermRoutingUse) {
			return board, problem.Forbidden
		}
		base, e := s.Dispatch(ctx, p, space, date, nil)
		if e != nil {
			return board, e
		}
		if !base.Editable {
			return board, problem.Forbidden
		}
		if c.Revision == nil || *c.Revision != base.Revision || date < time.Now().In(time.FixedZone("MSK", 3*3600)).Format(time.DateOnly) {
			return board, problem.Conflict.WithDetail("Обновите смену и выберите текущую или будущую дату.")
		}
		calc, cancel := context.WithTimeout(ctx, 22*time.Second)
		defer cancel()
		if e = base.roadPlan(calc, s.Roads, day, c.Planning, p.UserID.String()); e != nil {
			if calc.Err() == context.DeadlineExceeded {
				return board, problem.Unavailable.WithDetail("Расчёт превысил 22 секунды. Сократите число машин или заказов.")
			}
			return board, e
		}
		raw, e := json.Marshal(base.Day)
		if e != nil {
			return board, e
		}
		base.Preview = fmt.Sprintf("%x", sha256.Sum256(raw))
		if c.Action == "previewRoadPlan" {
			return base, nil
		}
		if c.Preview != base.Preview {
			return board, problem.Conflict.WithDetail("План изменился. Повторите предварительный расчёт.")
		}
		calculated = &base.Day
	}
	err = db.InTx(ctx, s.Pool, func(tx pgx.Tx) error {
		lock := " FOR SHARE OF w,m"
		if c != nil {
			lock = " FOR UPDATE OF w,m"
		}
		var role string
		err := tx.QueryRow(ctx, `SELECT m.role FROM team.space w JOIN team.member m ON w.id=m.space_id
   WHERE w.id=$1 AND m.user_id=$2`+lock, space, p.UserID).Scan(&role)
		if err != nil {
			return err
		}
		board.Editable = driver || role == "owner" || role == "editor"
		if c != nil && !board.Editable {
			return problem.Forbidden
		}
		err = tx.QueryRow(ctx, `SELECT coalesce(f.revision,0),coalesce(f.vehicles,'[]'::jsonb),
     coalesce(d.manifest,'{"orders":[],"trips":[]}'::jsonb),
     ARRAY(SELECT to_char(service_date,'YYYY-MM-DD') FROM team.dispatch WHERE space_id=$1 AND NOT $3::boolean ORDER BY service_date DESC)
    FROM team.space w LEFT JOIN team.fleet f ON f.space_id=w.id
    LEFT JOIN team.dispatch d ON d.space_id=w.id AND d.service_date=$2
    WHERE w.id=$1`, space, day, driver).Scan(&board.Revision, &board.Vehicles, &board.Day, &board.Dates)
		if err != nil {
			return err
		}
		if err = board.loadTeam(ctx, tx, space); err != nil {
			return err
		}
		if driver && !board.assignedTo(p.UserID.String(), c) {
			return problem.NotFound
		}
		if c == nil {
			return nil
		}
		if c.Revision == nil || *c.Revision != board.Revision {
			return problem.Conflict.WithDetail("Другой диспетчер изменил данные. Обновите смену и повторите действие.")
		}
		if err = board.checkVehicle(ctx, tx, space, *c); err != nil {
			return err
		}
		if calculated != nil {
			board.Day = *calculated
		} else if err = board.change(*c, p.UserID.String(), date, time.Now().UTC()); err != nil {
			return err
		}
		board.Revision++
		if _, err = tx.Exec(ctx, `INSERT INTO team.fleet(space_id,revision,vehicles) VALUES ($1,$2,$3)
    ON CONFLICT(space_id) DO UPDATE SET revision=EXCLUDED.revision,vehicles=EXCLUDED.vehicles`, space, board.Revision, board.Vehicles); err != nil {
			return err
		}
		if c.Action != "vehicle" && c.Action != "availability" {
			if _, err = tx.Exec(ctx, `INSERT INTO team.dispatch(space_id,service_date,manifest) VALUES ($1,$2,$3)
    ON CONFLICT(space_id,service_date) DO UPDATE SET manifest=EXCLUDED.manifest`, space, day, board.Day); err != nil {
				return err
			}
			if !driver {
				if err = tx.QueryRow(ctx, `SELECT ARRAY(SELECT to_char(service_date,'YYYY-MM-DD') FROM team.dispatch WHERE space_id=$1 ORDER BY service_date DESC)`, space).Scan(&board.Dates); err != nil {
					return err
				}
			}
		}
		if s.Changed != nil {
			if err = s.Changed(ctx, tx, space, date, board.Revision, c.Action); err != nil {
				return err
			}
		}
		return s.Audit.AuditTx(ctx, tx, &p, identity.AuditEntry{Action: "fleet." + c.Action, EntityType: "workspace", EntityID: space.String(), Details: map[string]any{"date": date, "revision": board.Revision}})
	})
	if err != nil {
		return Board{}, err
	}
	if driver {
		return board.driverBoard(p.UserID.String(), date), nil
	}
	return board, nil
}

func (b *Board) loadTeam(ctx context.Context, tx pgx.Tx, space uuid.UUID) error {
	rows, err := tx.Query(ctx, `SELECT u.id::text, u.name,
    m.role IN ('owner','editor') AND bool_or(rp.permission='fleet.manage') AS dispatcher,
    bool_or(rp.permission='fleet.drive') AS driver
    FROM team.member m JOIN core.app_user u ON u.id=m.user_id
    JOIN core.user_role r ON r.user_id=u.id JOIN core.role_permission rp USING(role_code)
    WHERE m.space_id=$1 AND u.status='active' AND rp.permission IN ('fleet.manage','fleet.drive')
    GROUP BY u.id,m.role ORDER BY u.name,u.id`, space)
	if err != nil {
		return err
	}
	defer rows.Close()
	b.Members, b.Drivers = []Member{}, []Member{}
	for rows.Next() {
		var m Member
		var dispatcher, driver bool
		if err := rows.Scan(&m.ID, &m.Name, &dispatcher, &driver); err != nil {
			return err
		}
		if dispatcher {
			b.Members = append(b.Members, m)
		}
		if driver || dispatcher {
			b.Drivers = append(b.Drivers, m)
		}
	}
	return rows.Err()
}

func (b *Board) checkVehicle(ctx context.Context, tx pgx.Tx, space uuid.UUID, c Command) error {
	if driver := b.activeDriver(c); driver != "" {
		var busy bool
		err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM team.dispatch d
    CROSS JOIN LATERAL jsonb_array_elements(d.manifest->'trips') t
    WHERE space_id=$1 AND manifest @> jsonb_build_object('trips',jsonb_build_array(jsonb_build_object('driverId',$2::text)))
    AND t->>'driverId'=$2 AND t ? 'started' AND NOT (t ? 'finished'))`, space, driver).Scan(&busy)
		if err != nil {
			return err
		}
		if busy {
			return problem.Conflict.WithDetail("Водитель ещё в рейсе. Проверьте незавершённые смены.")
		}
	}
	switch c.Action {
	case "vehicle":
		if !c.valid() || !nameOK(c.Profile, 64) {
			return problem.BadRequest
		}
		var ok bool
		err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM ref.vehicle_profile WHERE code=$1 AND payload_t*1000 >= $2::integer)`, c.Profile, c.KG).Scan(&ok)
		if err != nil {
			return err
		}
		if !ok {
			return problem.BadRequest.WithDetail("Грузоподъёмность превышает предел выбранного профиля.")
		}
	case "start", "availability":
		v := b.vehicle(c.VehicleID)
		if v == nil {
			return problem.NotFound
		}
		if c.Action == "availability" && v.Offline {
			return nil
		}
		// Смена могла начаться вчера и продолжиться после полуночи.
		var busy bool
		err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM team.dispatch d
    CROSS JOIN LATERAL jsonb_array_elements(d.manifest->'trips') t
    WHERE space_id=$1 AND manifest @> jsonb_build_object('trips',jsonb_build_array(jsonb_build_object('vehicleId',$2::text)))
    AND t->>'vehicleId'=$2 AND NOT (t ? 'finished') AND ($3::boolean OR t ? 'started'))`, space, v.ID, c.Action == "availability").Scan(&busy)
		if err != nil {
			return err
		}
		if busy {
			return problem.Conflict.WithDetail("Машина занята. Проверьте незавершённые рейсы и назначения в других сменах.")
		}
	}
	return nil
}
