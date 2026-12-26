package app

import (
	"testing"

	"github.com/google/uuid"

	"freightflow/internal/platform/dbtest"
)

func TestWatchAfterCommit(t *testing.T) {
	db := dbtest.New(t)
	ctx := t.Context()
	uid, id := uuid.New(), uuid.New()
	run := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	run("INSERT INTO core.app_user(id,email,name) VALUES($1,'watch@example.org','Тест')", uid)
	run("INSERT INTO core.role(code,name) VALUES('watch','test')")
	run("INSERT INTO core.role_permission VALUES('watch','map.view')")
	run("INSERT INTO core.user_role VALUES($1,'watch')", uid)
	run(`INSERT INTO infra.facility(id,name,type_code,point,confidence,osm_type,osm_id,source_code)
 VALUES ($1,'А','warehouse',ST_SetSRID(ST_Point(37,55),4326),0.7,'n',1,'osm')`, id)
	run("INSERT INTO notify.facility_watch(user_id,facility_id) VALUES($1,$2)", uid, id)
	check := func(want int) {
		t.Helper()
		var count int
		err := db.QueryRow(ctx, `SELECT count(*) FROM notify.notification n JOIN notify.outbox o ON o.payload->>'notificationId'=n.id::text
 WHERE n.user_id=$1 AND n.kind='facility_changed' AND o.type='notification.created'`, uid).Scan(&count)
		if err != nil || count != want {
			t.Fatal(count, want, err)
		}
	}
	run("UPDATE infra.facility SET updated_at=now()")
	run("BEGIN; UPDATE infra.facility SET name='Б'; ROLLBACK")
	run("BEGIN; UPDATE infra.facility SET name='Б'; UPDATE infra.facility SET name='А'; COMMIT")
	check(0)
	run("BEGIN; UPDATE infra.facility SET name='В'; UPDATE infra.facility SET name='Г', address='улица'; COMMIT")
	check(1)
	var ok bool
	if err := db.QueryRow(ctx, `SELECT link=$1 AND title LIKE '%Г' AND body LIKE '%адрес%' AND body LIKE '%название%' FROM notify.notification WHERE user_id=$2`, "/facilities/"+id.String(), uid).Scan(&ok); err != nil || !ok {
		t.Fatal(err, ok)
	}
	run("DELETE FROM core.user_role WHERE user_id=$1", uid)
	run("UPDATE infra.facility SET name='Д'")
	check(1)
	run("INSERT INTO core.user_role VALUES($1,'watch')", uid)
	run("DELETE FROM infra.facility")
	check(2)
	if err := db.QueryRow(ctx, "SELECT EXISTS(SELECT FROM notify.facility_watch WHERE user_id=$1)", uid).Scan(&ok); err != nil || ok {
		t.Fatal(err, ok)
	}
}
