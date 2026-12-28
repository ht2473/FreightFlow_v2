package workspaces

import (
	"bytes"
	"image"
	"image/png"
	"testing"

	"github.com/google/uuid"

	"freightflow/internal/identity"
	"freightflow/internal/platform/dbtest"
)

func TestProjectFiles(t *testing.T) {
	for _, f := range []Upload{
		{"../x.txt", []byte("x")},
		{"x.txt.exe", []byte("x")},
		{"x.svg", []byte("<svg/>")},
		{"x.png", []byte("x")},
		{"x.jpg", []byte("x")},
		{"x.txt", []byte{0xff}},
		{"x.txt", nil},
		{"x.txt", bytes.Repeat([]byte("A"), maxFile+1)},
	} {
		if f.normalize() == nil {
			t.Errorf("принят файл %s", f.Name)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	f := Upload{"Въезд.PNG", append(buf.Bytes(), []byte("EXTRA")...)}
	if err := f.normalize(); err != nil || f.Name != "Въезд.png" || bytes.Contains(f.Data, []byte("EXTRA")) {
		t.Fatal(err)
	}
}

func TestTeamwork(t *testing.T) {
	ctx := t.Context()
	pool := dbtest.New(t)
	users := identity.NewService(pool, nil)
	if err := users.SyncBuiltinRoles(ctx); err != nil {
		t.Fatal(err)
	}
	s := New(pool, users)
	create := func(name string) identity.Principal {
		t.Helper()
		u, e := users.CreateUser(ctx, nil, identity.CreateUserInput{Email: name + "@example.org", Name: name, Password: "рабочая группа 2026!", Roles: []string{identity.RoleOperator}}, identity.RequestMeta{})
		if e != nil {
			t.Fatal(e)
		}
		p, e := users.Principal(ctx, u.ID)
		if e != nil {
			t.Fatal(e)
		}
		return p
	}
	a, b, c := create("anna"), create("boris"), create("carol")
	space, err := s.Apply(ctx, a, Command{Action: "create", Organization: "Группа", Name: "Доставка"})
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range []identity.Principal{b, c} {
		if _, err = s.Apply(ctx, a, Command{Action: "add_member", Role: editor, Space: space, Email: m.Email}); err != nil {
			t.Fatal(err)
		}
	}
	project := uuid.New()
	if _, err = pool.Exec(ctx, "INSERT INTO team.project(id,space_id,name) VALUES($1,$2,'Перевозки')", project, space); err != nil {
		t.Fatal(err)
	}
	apply := func(p identity.Principal, op ProjectCommand, ok bool) {
		t.Helper()
		_, e := s.Apply(ctx, p, Command{Action: "project", Target: project, Space: space, Project: op})
		if (e == nil) != ok {
			t.Fatalf("%s, ожидали успех %v, ошибка %v", op.Op, ok, e)
		}
	}
	send := ProjectCommand{Op: "create", Card: Card{Kind: "message", Body: "Адрес проверен", Mentions: []uuid.UUID{a.UserID, c.UserID}}, Upload: &Upload{"Въезд.txt", []byte("Главные ворота")}}
	apply(b, send, true)
	inbox, err := s.Inbox(ctx, c)
	if err != nil || len(inbox) != 1 {
		t.Fatal(inbox, err)
	}
	id := inbox[0].ID
	if f, e := s.Attachment(ctx, c, space, project, id); e != nil || string(f.Data) != "Главные ворота" {
		t.Fatal(e)
	}
	remove := ProjectCommand{Op: "remove_attachment", ID: id}
	apply(c, remove, false)
	apply(a, ProjectCommand{Op: "read", ID: id}, true)
	if items, e := s.Inbox(ctx, a); e != nil || len(items) != 0 {
		t.Fatal(items, e)
	}
	apply(a, ProjectCommand{Op: "access", ID: c.UserID, Value: "none"}, true)
	if _, e := s.Attachment(ctx, c, space, project, id); e == nil {
		t.Fatal("доступ к вложению сохранился")
	}
	if items, e := s.Inbox(ctx, c); e != nil || len(items) != 0 {
		t.Fatal(items, e)
	}
	apply(b, send, false)
	apply(a, remove, true)
	if _, e := s.Attachment(ctx, b, space, project, id); e == nil {
		t.Fatal("вложение не удалено")
	}
	if data, e := s.Board(ctx, b, space, project, uuid.Nil); e != nil || len(data.Cards) != 1 || data.Cards[0].Author != "boris" || data.Cards[0].Card.Attachment != nil {
		t.Fatal(data, e)
	}
	if _, err = pool.Exec(ctx, "INSERT INTO team.fleet(space_id,revision,vehicles) VALUES($1,1,'[]')", space); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, "INSERT INTO team.dispatch(space_id,service_date,manifest) VALUES($1,'2027-01-03','{}')", space); err != nil {
		t.Fatal(err)
	}
	plan := Card{Kind: "material", Title: "План", Shift: "2027-01-03", FleetRevision: 1, Reviewer: &b.UserID}
	apply(a, ProjectCommand{Op: "create", Card: plan}, true)
	data, err := s.Board(ctx, b, space, project, uuid.Nil)
	if err != nil || len(data.Cards) != 2 || data.Fleet == nil || data.Fleet.Revision != 1 {
		t.Fatal(data, err)
	}
	if rows, e := s.Agenda(ctx, b); e != nil || len(rows) != 1 || rows[0].Reviews != 1 {
		t.Fatal(rows, e)
	}
	vote := ProjectCommand{Op: "approve", ID: data.Cards[0].ID, Version: 1}
	if _, err = pool.Exec(ctx, "UPDATE team.fleet SET revision=2 WHERE space_id=$1", space); err != nil {
		t.Fatal(err)
	}
	apply(b, vote, false)
	plan.FleetRevision = 2
	apply(a, ProjectCommand{Op: "edit", ID: vote.ID, Version: 1, Card: plan}, true)
	vote.Version = 2
	apply(b, vote, true)
}
