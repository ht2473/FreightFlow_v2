package notify

import (
	"context"
	"encoding/json"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// В очередь попадает только указатель на редакцию. Состав заказов получатель
// запрашивает отдельно с действующим токеном и правами участника.
const subscriptions = ` FROM team.fleet_hook h JOIN team.member m USING(space_id,user_id)
 JOIN core.app_user u ON u.id=h.user_id
 JOIN notify.webhook w ON w.id=h.webhook_id AND w.user_id=h.user_id
 WHERE m.role='owner' AND u.status='active' AND w.enabled
 AND EXISTS (SELECT FROM core.user_role r JOIN core.role_permission p USING(role_code)
 WHERE r.user_id=u.id AND p.permission='fleet.manage')`

func (s *Service) FleetChanged(ctx context.Context, tx pgx.Tx, space uuid.UUID, date string, revision int64, action string) error {
	if s == nil || action == "driverPosition" {
		return nil
	}
	payload, err := json.Marshal(map[string]any{"space": space, "date": date, "revision": revision, "action": action})
	if err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `INSERT INTO notify.delivery(id,user_id,channel,webhook_id,event,payload)
 SELECT gen_random_uuid(),h.user_id,'webhook',h.webhook_id,'fleet.changed',$2`+subscriptions+` AND h.space_id=$1 RETURNING id`, space, payload)
	if err != nil {
		return err
	}
	pending, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return err
	}
	if s.jobs == nil {
		return nil
	}
	for _, id := range pending {
		if _, err = s.jobs.InsertTx(ctx, tx, DeliverArgs{ID: id}, deliverOpts(time.Now())); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) acceptsFleet(ctx context.Context, d delivery) error {
	var v struct{ Space uuid.UUID }
	if json.Unmarshal(d.Payload, &v) != nil || d.WebhookID == nil {
		return errPermanent
	}
	var ok bool
	err := s.pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1"+subscriptions+" AND h.webhook_id=$1 AND h.space_id=$2 AND h.user_id=$3)", *d.WebhookID, v.Space, d.UserID).Scan(&ok)
	if err != nil {
		return err
	}
	if !ok {
		return errPermanent
	}
	return nil
}
