package workspaces

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"

	"freightflow/internal/identity"
	"freightflow/internal/platform/dbtest"
	"freightflow/internal/platform/problem"
)

const atlasView = "/cartography?c=37.6%2C55.75&z=14.75&pitch=41&bearing=-15&mode=buildings&day=2026-12-25"

func TestAtlasView(t *testing.T) {
	for _, query := range []string{"", "&compare=heat&other=2026-12-24", "&zone=37.1%2C55.4%3A38%2C55.9"} {
		if !validResource(atlasView + query) {
			t.Error(query)
		}
	}
	for _, query := range []string{"&mode=heat", "&compare=heat", "&other=2026-11-25", "&compare=area&other=2026-02-29", "&compare=files&other=2026-11-25", "&zone=38,55.8:37,55.3", "&zone=0,0:39,56", "&file=local", "&unknown=1"} {
		if validResource(atlasView + query) {
			t.Error(query)
		}
	}
}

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
	if rows, e := s.Agenda(ctx, a); e != nil || len(rows) != 1 || rows[0].Reviews != 1 {
		t.Fatal(rows, e)
	}
	if rows, e := s.Agenda(ctx, b); e != nil || len(rows) != 1 || rows[0].Reviews != 0 || rows[0].Tasks != 1 {
		t.Fatal(rows, e)
	}
	vote := ProjectCommand{Op: "approve", ID: current.ID, Version: 1}
	deny(b, vote, problem.Forbidden)
	change(a, vote)
	if rows, e := s.Agenda(ctx, a); e != nil || len(rows) != 0 {
		t.Fatal(rows, e)
	}
	if board().Cards[0].Card.Status != "approved" {
		t.Fatal(board())
	}
	material.Link = atlasView
	change(b, ProjectCommand{Op: "edit", ID: current.ID, Version: 2, Card: material})
	if view := board().Cards[0].Card; view.Status != "review" || view.Link != atlasView {
		t.Fatal(board())
	}
	change(a, ProjectCommand{Op: "access", ID: b.UserID, Value: "reader"})
	deny(b, ProjectCommand{Op: "create", Card: task}, problem.Forbidden)
	deny(b, ProjectCommand{Op: "create", Card: material}, problem.Forbidden)
	if v, err := s.Board(ctx, b, space, project, current.ID); err != nil || len(v.Cards) != 3 || v.Cards[0].Card.Link != atlasView || v.Cards[1].Card.Link != "/map?c=37,56" {
		t.Fatal(v, err)
	}
	previous := board().Sequence
	change(a, ProjectCommand{Op: "access", ID: b.UserID, Value: "none"})
	if _, e := s.BoardSince(ctx, b, space, project, previous); e == nil {
		t.Fatal("доступ через повторное чтение")
	}
	if rows, e := s.Agenda(ctx, b); e != nil || len(rows) != 0 {
		t.Fatal(rows, e)
	}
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

func TestBoardLoad(t *testing.T) {
	ctx := t.Context()
	pool := dbtest.New(t)
	s := New(pool, identity.NewService(pool, nil))
	p := identity.Principal{UserID: uuid.New(), Permissions: []identity.Permission{identity.PermMapView}}
	if _, err := pool.Exec(ctx, "INSERT INTO core.app_user (id,name,email) VALUES ($1,'Аналитик','analyst@example.org')", p.UserID); err != nil {
		t.Fatal(err)
	}
	space, err := s.Apply(ctx, p, Command{Action: "create", Organization: "Отдел", Name: "Анализ"})
	if err != nil {
		t.Fatal(err)
	}
	id := uuid.New()
	if _, err = pool.Exec(ctx, "INSERT INTO team.project(id,space_id,name) VALUES($1,$2,'Площадки')", id, space); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `INSERT INTO team.revision(project_id,card_id,author_id,version,action,payload)
 SELECT $1,gen_random_uuid(),$2,1,'create',jsonb_build_object('kind','task','status','todo','title','Площадка '||n,'priority','normal','assignee',$2::uuid,'due','2000-01-01')
 FROM generate_series(1,1000) n`, id, p.UserID); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	data, err := s.Board(ctx, p, space, id, uuid.Nil)
	if err != nil || len(data.Cards) != 1000 || data.Sequence != 1000 {
		t.Fatal("первая загрузка", err)
	}
	full := time.Since(start)
	start = time.Now()
	small, err := s.BoardSince(ctx, p, space, id, data.Sequence)
	if err != nil || !small.Unchanged || len(small.Cards) > 0 {
		t.Fatal("повторная загрузка", err)
	}
	reduced := time.Since(start)
	first, _ := json.Marshal(data)
	again, _ := json.Marshal(small)
	t.Logf("1000 задач, выдача %s, %d байт, без изменений %s, %d байт", full, len(first), reduced, len(again))
	task := data.Cards[0]
	task.Card.Status = "done"
	if _, err = s.Apply(ctx, p, Command{Action: "project", Space: space, Target: id, Project: ProjectCommand{Op: "edit", ID: task.ID, Version: 1, Card: task.Card}}); err != nil {
		t.Fatal(err)
	}
	agenda, err := s.Agenda(ctx, p)
	if err != nil || len(agenda) != 1 || agenda[0].Tasks != 999 || agenda[0].Late != 999 {
		t.Fatal(agenda, err)
	}
}
