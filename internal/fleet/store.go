package fleet

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"freightflow/internal/identity"
	"freightflow/internal/platform/db"
	"freightflow/internal/platform/problem"
)

type Service struct {
	Pool  *pgxpool.Pool
	Audit *identity.Service
}

func (s Service) Dispatch(ctx context.Context, p identity.Principal, space uuid.UUID, date string, c *Command) (Board, error) {
	var board Board
	if p.ReadOnly || !p.Has(identity.PermFleetManage) {
		return board, problem.Forbidden
	}
	day, err := time.Parse(time.DateOnly, date)
	if err != nil || day.Year() < 2000 || day.Year() > 2100 {
		return board, problem.BadRequest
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
		board.Editable = role == "owner" || role == "editor"
		if c != nil && !board.Editable {
			return problem.Forbidden
		}
		err = tx.QueryRow(ctx, `SELECT coalesce(f.revision,0),coalesce(f.vehicles,'[]'::jsonb),
     coalesce(d.manifest,'{"orders":[],"trips":[]}'::jsonb),
     ARRAY(SELECT to_char(service_date,'YYYY-MM-DD') FROM team.dispatch WHERE space_id=$1 ORDER BY service_date DESC)
    FROM team.space w LEFT JOIN team.fleet f ON f.space_id=w.id
    LEFT JOIN team.dispatch d ON d.space_id=w.id AND d.service_date=$2
    WHERE w.id=$1`, space, day).Scan(&board.Revision, &board.Vehicles, &board.Day, &board.Dates)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT u.id::text,u.name FROM team.member m JOIN core.app_user u ON u.id=m.user_id
   WHERE m.space_id=$1 AND m.role IN ('owner','editor') AND u.status='active'
   AND EXISTS(SELECT 1 FROM core.user_role r JOIN core.role_permission rp USING(role_code)
    WHERE r.user_id=u.id AND rp.permission='fleet.manage') ORDER BY u.name,u.id`, space)
		if err != nil {
			return err
		}
		board.Members, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Member])
		if err != nil || c == nil {
			return err
		}
		if c.Revision == nil || *c.Revision != board.Revision {
			return problem.Conflict.WithDetail("Другой диспетчер изменил данные. Обновите смену и повторите действие.")
		}
		if err = board.checkVehicle(ctx, tx, space, *c); err != nil {
			return err
		}
		if err = board.change(*c, p.UserID.String(), date, time.Now().UTC()); err != nil {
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
			if err = tx.QueryRow(ctx, `SELECT ARRAY(SELECT to_char(service_date,'YYYY-MM-DD') FROM team.dispatch WHERE space_id=$1 ORDER BY service_date DESC)`, space).Scan(&board.Dates); err != nil {
				return err
			}
		}
		return s.Audit.AuditTx(ctx, tx, &p, identity.AuditEntry{Action: "fleet." + c.Action, EntityType: "workspace", EntityID: space.String(), Details: map[string]any{"date": date, "revision": board.Revision}})
	})
	return board, err
}

func (b *Board) checkVehicle(ctx context.Context, tx pgx.Tx, space uuid.UUID, c Command) error {
	switch c.Action {
	case "vehicle":
		if !c.Capacity.valid() || !nameOK(c.Profile, 64) {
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
