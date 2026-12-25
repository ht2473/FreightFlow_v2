package workspaces

import (
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"

	"freightflow/internal/identity"
	"freightflow/internal/platform/dbtest"
	"freightflow/internal/platform/problem"
	"freightflow/internal/scenario"
)

func TestWorkspaceAccess(t *testing.T) {
	ctx := t.Context()
	pool := dbtest.New(t)
	s := New(pool, identity.NewService(pool, nil))
	sc := scenario.New(pool, nil, nil, nil)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	user := func(name string) identity.Principal {
		p := identity.Principal{UserID: uuid.New(), Name: name, Email: name + "@example.org", Permissions: []identity.Permission{identity.PermMapView, identity.PermScenariosManage, identity.PermReportsView}}
		exec("INSERT INTO core.app_user (id,name,email) VALUES ($1,$2,$3)", p.UserID, p.Name, p.Email)
		return p
	}
	alice, bob, carol := user("alice"), user("bob"), user("carol")
	apply := func(p identity.Principal, c Command) uuid.UUID {
		t.Helper()
		id, err := s.Apply(ctx, p, c)
		if err != nil {
			t.Fatalf("%s: %v", c.Action, err)
		}
		return id
	}
	deny := func(p identity.Principal, c Command) {
		t.Helper()
		if _, err := s.Apply(ctx, p, c); err == nil {
			t.Fatalf("разрешено %s для %s", c.Action, p.Name)
		}
	}
	space := apply(alice, Command{Action: "create", Organization: "Логистика", Name: "Запад"})
	all, err := s.List(ctx, alice.UserID)
	if err != nil || len(all) != 1 {
		t.Fatalf("список %+v: %v", all, err)
	}
	org := all[0].OrganizationID
	other := apply(alice, Command{Action: "create", OrganizationID: org, Name: "Восток"})
	deny(bob, Command{Action: "create", OrganizationID: org, Name: "Юг"})
	deny(alice, Command{Action: "remove_member", Space: space, Target: alice.UserID})
	deny(alice, Command{Action: "add_member", Space: space, Role: owner, Email: bob.Email})
	apply(alice, Command{Action: "add_member", Space: space, Role: editor, Email: strings.ToUpper(bob.Email)})
	apply(alice, Command{Action: "add_member", Space: space, Role: reader, Email: carol.Email})
	deny(bob, Command{Action: "change_role", Space: space, Role: editor, Target: carol.UserID})
	deny(carol, Command{Action: "rename_org", Space: space, Name: "Юг"})
	if _, err = s.Details(ctx, bob, other); !errors.Is(err, problem.NotFound) {
		t.Fatalf("изоляция групп: %v", err)
	}
	scenarioID, reportID, fid := uuid.New(), uuid.New(), uuid.New()
	exec(`INSERT INTO scenario.scenario(id,user_id,name,params,status) VALUES ($1,$2,'Тест','{}','done')`, scenarioID, bob.UserID)
	exec(`INSERT INTO report.report(id,user_id,template,format,title,status) VALUES ($1,$2,'facility','pdf','Тест','done')`, reportID, bob.UserID)
	exec(`INSERT INTO infra.facility(id,name,type_code,point,confidence,osm_type,osm_id,source_code) VALUES ($1,'Склад','warehouse',ST_SetSRID(ST_Point(37.6,55.7),4326),0.9,'w',1,'osm')`, fid)
	shareScenario := Command{Action: "share_scenario", Space: space, Target: scenarioID}
	shareReport := Command{Action: "share_report", Space: space, Target: reportID}
	deny(alice, shareScenario)
	deny(alice, shareReport)
	apply(bob, shareScenario)
	apply(bob, shareReport)
	deny(bob, shareReport)
	if _, err = sc.View(ctx, carol.UserID, scenarioID); err != nil {
		t.Fatal(err)
	}
	if _, err = sc.Get(ctx, carol.UserID, scenarioID); !errors.Is(err, scenario.ErrNotFound) {
		t.Fatal("доступ без прав владельца")
	}
	if err = sc.Delete(ctx, carol.UserID, scenarioID); !errors.Is(err, scenario.ErrNotFound) {
		t.Fatalf("удаление чужого сценария: %v", err)
	}

	post := Command{Action: "comment", Space: space, Target: fid, Body: " Выезд со двора "}
	deny(carol, post)
	deny(bob, Command{Action: "comment", Space: space, Target: fid, Body: strings.Repeat("я", 2001)})
	apply(bob, post)
	discussion, err := s.Discussion(ctx, carol, space, fid, nil)
	if err != nil || len(discussion.Comments) != 1 || discussion.Comments[0].Body != "Выезд со двора" {
		t.Fatalf("обсуждение: %+v %v", discussion, err)
	}
	id := discussion.Comments[0].ID
	edit := Command{Action: "edit_comment", Space: space, Target: id, Body: "Въезд со двора"}
	deny(alice, edit)
	apply(bob, edit)
	deny(carol, Command{Action: "delete_comment", Space: space, Target: id})
	for range 50 {
		apply(bob, post)
	}
	discussion, err = s.Discussion(ctx, carol, space, fid, nil)
	if err != nil || len(discussion.Comments) != 50 || discussion.Next == nil {
		t.Fatalf("первая страница: %v", err)
	}
	discussion, err = s.Discussion(ctx, carol, space, fid, discussion.Next)
	if err != nil || len(discussion.Comments) != 1 || discussion.Next != nil || discussion.Comments[0].Body != edit.Body || discussion.Comments[0].EditedAt == nil {
		t.Fatalf("история: %+v %v", discussion, err)
	}
	d, err := s.Details(ctx, carol, space)
	if err != nil || len(d.Publications) != 2 || len(d.Members) != 3 || len(d.Threads) != 1 {
		t.Fatalf("содержимое: %+v %v", d, err)
	}
	var reportPub uuid.UUID
	for _, item := range d.Publications {
		if item.CanRemove {
			t.Error("чужая публикация доступна для удаления")
		}
		if item.Kind == "report" {
			reportPub = item.ID
		}
	}
	limited := carol
	limited.Permissions = []identity.Permission{identity.PermMapView}
	if d, err = s.Details(ctx, limited, space); err != nil || len(d.Publications) != 0 {
		t.Fatal("проверка прав")
	}
	if _, _, err = s.ReportAccess(ctx, limited, space, reportPub); !errors.Is(err, problem.Forbidden) {
		t.Fatal("прямое скачивание без прав")
	}
	if author, rid, err := s.ReportAccess(ctx, carol, space, reportPub); err != nil || rid != reportID || author != bob.UserID {
		t.Fatalf("скачивание: %v", err)
	}
	checkRevoked := func() {
		t.Helper()
		if _, _, err = s.ReportAccess(ctx, carol, space, reportPub); err == nil {
			t.Error("отчёт после отзыва")
		}
		if _, err = sc.View(ctx, carol.UserID, scenarioID); !errors.Is(err, scenario.ErrNotFound) {
			t.Error("сценарий после отзыва")
		}
	}
	apply(alice, Command{Action: "change_role", Space: space, Target: bob.UserID, Role: reader})
	checkRevoked()
	deny(bob, shareScenario)
	apply(alice, Command{Action: "change_role", Space: space, Target: bob.UserID, Role: editor})
	apply(bob, shareScenario)
	apply(bob, shareReport)
	if err = pool.QueryRow(ctx, "SELECT id FROM team.publication WHERE report_id=$1", reportID).Scan(&reportPub); err != nil {
		t.Fatal(err)
	}
	deny(carol, Command{Action: "unpublish", Space: space, Target: reportPub})
	exec("UPDATE report.report SET expires_at=now()-interval '1 second' WHERE id=$1", reportID)
	if _, _, err = s.ReportAccess(ctx, carol, space, reportPub); err == nil {
		t.Fatal("доступ к истёкшему файлу")
	}
	exec("UPDATE report.report SET expires_at=now()+interval '1 day' WHERE id=$1", reportID)
	apply(carol, Command{Action: "remove_member", Space: space, Target: carol.UserID})
	checkRevoked()
	if _, err = s.Discussion(ctx, carol, space, fid, nil); err == nil {
		t.Fatal("чтение после выхода")
	}
	apply(alice, Command{Action: "remove_member", Space: space, Target: bob.UserID})
	if d, err = s.Details(ctx, alice, space); err != nil || len(d.Publications) != 0 {
		t.Fatal("публикации после исключения автора")
	}
	apply(alice, Command{Action: "delete_comment", Space: space, Target: id})
	apply(alice, Command{Action: "delete", Space: space})
	apply(alice, Command{Action: "delete", Space: other})
	if _, err = sc.Get(ctx, bob.UserID, scenarioID); err != nil {
		t.Fatal("утерян оригинал")
	}
	var count int
	if err = pool.QueryRow(ctx, "SELECT count(*) FROM team.organization WHERE id=$1", org).Scan(&count); err != nil || count != 0 {
		t.Fatal("пустая организация")
	}
}
