package notify

import (
	"testing"

	"github.com/google/uuid"
)

func TestFleetSubscription(t *testing.T) {
	ctx := t.Context()
	e := setup(t)
	space := uuid.New()
	hookID := uuid.New()
	e.exec(t, `INSERT INTO team.organization (id,owner_id,name) VALUES($1,$2,'Перевозчик')`, space, e.owner)
	e.exec(t, `INSERT INTO team.space (id,organization_id,name) VALUES($1,$1,'Восток')`, space)
	e.exec(t, `INSERT INTO team.member (space_id,user_id,role) VALUES($1,$2,'owner')`, space, e.owner)
	e.exec(t, `INSERT INTO notify.webhook(id,user_id,name,url,secret) VALUES($1,$2,'Смены','https://example.org','test')`, hookID, e.owner)
	e.exec(t, `INSERT INTO team.fleet_hook(webhook_id,space_id,user_id) VALUES($1,$2,$3)`, hookID, space, e.owner)
	tx, err := e.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	for _, action := range []string{"driverPosition", "importOrders"} {
		if err = e.svc.FleetChanged(ctx, tx, space, "2026-12-29", 5, action); err != nil {
			t.Fatal(err)
		}
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if e.count(t, `SELECT count(*) FROM notify.delivery WHERE event='fleet.changed'`) != 1 {
		t.Fatal("unexpected deliveries")
	}
	var d delivery
	if err = e.pool.QueryRow(ctx, `SELECT user_id,webhook_id,payload FROM notify.delivery WHERE event='fleet.changed'`).Scan(&d.UserID, &d.WebhookID, &d.Payload); err != nil {
		t.Fatal(err)
	}
	if err = e.svc.acceptsFleet(ctx, d); err != nil {
		t.Fatal(err)
	}
	e.exec(t, `DELETE FROM team.fleet_hook WHERE webhook_id=$1`, hookID)
	if e.svc.acceptsFleet(ctx, d) == nil {
		t.Fatal("delivery after unsubscribe")
	}
}
