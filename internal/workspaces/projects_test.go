package workspaces

import (
	"errors"
	"testing"

	"github.com/google/uuid"

	"freightflow/internal/identity"
	"freightflow/internal/platform/dbtest"
	"freightflow/internal/platform/problem"
)

func TestProjectChanges(t *testing.T) {
	ctx := t.Context()
	pool := dbtest.New(t)
	s := New(pool, identity.NewService(pool, nil))
	user := func(name string) identity.Principal {
		t.Helper()
		p := identity.Principal{UserID: uuid.New(), Name: name, Email: name + "@example.org", Permissions: []identity.Permission{identity.PermMapView}}
		if _, err := pool.Exec(ctx, "INSERT INTO core.app_user (id,name,email) VALUES ($1,$2,$3)", p.UserID, p.Name, p.Email); err != nil {
			t.Fatal(err)
		}
		return p
	}
	a, b, c := user("anna"), user("bob"), user("carol")
	apply := func(p identity.Principal, cmd Command) uuid.UUID {
		t.Helper()
		id, err := s.Apply(ctx, p, cmd)
		if err != nil {
			t.Fatal(cmd.Action, cmd.Project.Op, err)
		}
		return id
	}
	space := apply(a, Command{Action: "create", Organization: "Отдел", Name: "Анализ"})
	apply(a, Command{Action: "add_member", Space: space, Email: b.Email, Role: editor})
	apply(a, Command{Action: "create_project", Space: space, Name: "Площадки"})
	d, err := s.Details(ctx, b, space)
	if err != nil || len(d.Projects) != 1 {
		t.Fatal(d, err)
	}
	project := d.Projects[0].ID
	change := func(p identity.Principal, op ProjectCommand) {
		t.Helper()
		apply(p, Command{Space: space, Target: project, Action: "project", Project: op})
	}
	deny := func(p identity.Principal, op ProjectCommand, want error) {
		t.Helper()
		_, err := s.Apply(ctx, p, Command{Space: space, Target: project, Action: "project", Project: op})
		if err == nil || want != nil && !errors.Is(err, want) {
			t.Fatalf("ожидали отказ %v, получено %v", want, err)
		}
	}
	board := func() *Board {
		t.Helper()
		data, err := s.Board(ctx, a, space, project, uuid.Nil)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	change(b, ProjectCommand{Op: "visit"})
	change(b, ProjectCommand{Op: "subscribe", Value: "direct"})
	if v := board(); len(v.Members) != 2 || !v.Members[0].Online && !v.Members[1].Online {
		t.Fatal(v)
	}
	task := Card{Kind: "task", Priority: "normal", Title: "Проверить адрес", Due: "2027-01-12", Status: "todo", Assignee: &b.UserID}
	deny(c, ProjectCommand{Op: "create", Card: task}, nil)
	change(a, ProjectCommand{Op: "create", Card: task})
	v := board()
	if len(v.Cards) != 1 {
		t.Fatal(v)
	}
	id := v.Cards[0].ID
	task.Status = "doing"
	op := ProjectCommand{Op: "edit", ID: id, Version: 1, Card: task}
	change(b, op)
	deny(a, op, nil)
	change(a, ProjectCommand{Op: "restore", ID: id, Version: 2, Restore: 1})
	history, err := s.Board(ctx, a, space, project, id)
	if err != nil || len(history.Cards) != 3 || history.Cards[0].Card.Status != "todo" {
		t.Fatal(history, err)
	}
	change(b, ProjectCommand{Op: "create", Card: Card{Kind: "message", Body: "Адрес указан верно", Parent: &id, Mention: &a.UserID}})
	var count int
	if err = pool.QueryRow(ctx, "SELECT count(*) FROM notify.notification WHERE kind='workspace' AND user_id=$1", a.UserID).Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
	material := Card{Kind: "material", Title: "Карта", Link: "/map?c=37,56", Status: "approved"}
	change(b, ProjectCommand{Op: "create", Card: material})
	current := board().Cards[0]
	if current.Card.Status != "review" {
		t.Fatal(current)
	}
	vote := ProjectCommand{Op: "approve", ID: current.ID, Version: 1}
	deny(b, vote, problem.Forbidden)
	change(a, vote)
	if board().Cards[0].Card.Status != "approved" {
		t.Fatal(board())
	}
	change(b, ProjectCommand{Op: "edit", ID: current.ID, Version: 2, Card: material})
	if board().Cards[0].Card.Status != "review" {
		t.Fatal(board())
	}
	change(a, ProjectCommand{Op: "access", ID: b.UserID, Value: "reader"})
	deny(b, ProjectCommand{Op: "create", Card: task}, problem.Forbidden)
	change(a, ProjectCommand{Op: "access", ID: b.UserID, Value: "none"})
	if _, err = s.Board(ctx, b, space, project, id); err == nil {
		t.Fatal("доступ сохранился после отзыва")
	}
	d, err = s.Details(ctx, b, space)
	if err != nil || len(d.Projects) != 0 {
		t.Fatal(d, err)
	}
	deny(a, ProjectCommand{Op: "create", Card: task}, nil)
	deny(b, ProjectCommand{Op: "delete"}, nil)
	change(a, ProjectCommand{Op: "rename", Value: "Проверка"})
	if board().Project.Name != "Проверка" {
		t.Fatal("название проекта не обновилось")
	}
	change(a, ProjectCommand{Op: "delete"})
	if _, err = s.Board(ctx, a, space, project, id); err == nil {
		t.Fatal("после удаления проект остался доступен")
	}
	apply(a, Command{Action: "delete", Space: space})
}

func TestProjectCard(t *testing.T) {
	for _, link := range []string{"https://example.org/map?c=1,2", "//other/map?c=1,2", "/network?name=a", "/api", "/map"} {
		if validResource(link) {
			t.Error(link)
		}
	}
	task := Card{Kind: "task", Title: "Проверка", Due: "2027-02-29", Status: "doing", Priority: "high"}
	if task.validate("create") == nil {
		t.Fatal("некорректный срок")
	}
}
