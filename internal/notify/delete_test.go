package notify

import (
	"errors"
	"testing"

	"github.com/google/uuid"
)

func TestDeleteNotifications(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	e := setup(t)
	add := func(user uuid.UUID) uuid.UUID {
		t.Helper()
		id := uuid.New()
		if _, err := e.pool.Exec(ctx, `INSERT INTO notify.notification (id,user_id,kind,title) VALUES ($1,$2,'test','Тест')`, id, user); err != nil {
			t.Fatal(err)
		}
		return id
	}
	own, other := add(e.owner), add(e.op)
	if _, err := e.pool.Exec(ctx, `INSERT INTO notify.delivery (id,user_id,notification_id,channel,event) VALUES ($1,$2,$3,'email','test')`, uuid.New(), e.owner, own); err != nil {
		t.Fatal(err)
	}
	remove := func(ids []uuid.UUID, op string, version string, want int64) {
		t.Helper()
		n, err := e.svc.DeleteNotifications(ctx, e.owner, ids, op == "clearArchive", op, version)
		if want < 0 && errors.Is(err, ErrInboxChanged) {
			return
		}
		if err != nil || n != want {
			t.Fatalf("%s: %d %v", op, n, err)
		}
	}
	remove([]uuid.UUID{own, other}, "deleteInbox", "", -1)
	remove([]uuid.UUID{own}, "deleteArchived", "", -1)
	remove([]uuid.UUID{own}, "deleteInbox", "", 1)
	if e.count(t, `SELECT count(*) FROM notify.delivery WHERE notification_id IS NULL AND status='pending'`) != 1 {
		t.Fatal("delivery lost")
	}
	archive := func(id uuid.UUID) {
		t.Helper()
		if err := e.svc.ChangeInbox(ctx, e.owner, []uuid.UUID{id}, false, "archive"); err != nil {
			t.Fatal(err)
		}
	}
	version := func(want int) string {
		t.Helper()
		a, err := e.svc.Inbox(ctx, e.owner, false, true, 1, "")
		if err != nil || a.ArchivedCount != want || (want > 1 && a.Next == "") {
			t.Fatalf("archive %+v %v", a, err)
		}
		return a.ArchiveVersion
	}
	first := add(e.owner)
	archive(first)
	archive(add(e.owner))
	v := version(2)
	remove([]uuid.UUID{first}, "deleteArchived", "", 1)
	archive(add(e.owner))
	remove(nil, "clearArchive", v, -1)
	incoming := add(e.owner)
	remove(nil, "clearArchive", version(2), 2)
	version(0)
	for user, id := range map[uuid.UUID]uuid.UUID{e.owner: incoming, e.op: other} {
		page, err := e.svc.List(ctx, user, false, 10, "")
		if err != nil || page.Unread != 1 || len(page.Items) != 1 || page.Items[0].ID != id {
			t.Fatalf("remaining inbox %+v %v", page, err)
		}
	}
}
