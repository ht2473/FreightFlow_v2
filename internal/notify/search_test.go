package notify

import (
	"testing"

	"github.com/google/uuid"

	"freightflow/internal/platform/dbtest"
)

func TestSearchInbox(t *testing.T) {
	s := Service{pool: dbtest.New(t)}
	ctx := t.Context()
	a, b := uuid.New(), uuid.New()
	if _, err := s.pool.Exec(ctx, "INSERT INTO core.app_user(id,email,name) VALUES($1,'a@example.org','А'),($2,'b@example.org','Б')", a, b); err != nil {
		t.Fatal(err)
	}
	for i, id := range []uuid.UUID{a, a, a, b, a} {
		if _, err := s.pool.Exec(ctx, `INSERT INTO notify.notification(id,user_id,kind,title,body,archived_at) VALUES(uuidv7(),$1,'test',
 CASE WHEN $2=1 THEN 'Склад 5%' ELSE 'Тест' END,CASE WHEN $2 IN (0,3,4) THEN 'склад 5%' ELSE '…' END, CASE WHEN $2=4 THEN now() END)`, id, i); err != nil {
			t.Fatal(err)
		}
	}
	first, err := s.SearchInbox(ctx, a, false, false, 1, "", " СКЛАД 5% ")
	if err != nil || len(first.Items) != 1 || first.Next == "" || first.Unread != 3 {
		t.Fatal(err, first)
	}
	last, err := s.SearchInbox(ctx, a, false, false, 1, first.Next, "склад 5%")
	if err != nil || len(last.Items) != 1 || last.Next != "" || last.Items[0].ID == first.Items[0].ID {
		t.Fatal(err, last)
	}
	archived, err := s.SearchInbox(ctx, a, false, true, 20, "", "%")
	if err != nil || len(archived.Items) != 1 {
		t.Fatal(err, archived)
	}
	none, err := s.SearchInbox(ctx, a, false, false, 20, "", "_")
	if err != nil || len(none.Items) != 0 {
		t.Fatal(err, none)
	}
}
