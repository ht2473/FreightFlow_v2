package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"

	"freightflow/internal/identity"
	"freightflow/internal/platform/dbtest"
	"freightflow/internal/platform/session"
)

func TestPanelPermissions(t *testing.T) {
	p := identity.Principal{Permissions: []identity.Permission{identity.PermAuditView}}
	if !panelAccess(p, false, false) || panelAccess(p, false, true) {
		t.Fatal("audit permission")
	}
	p.Permissions = append(p.Permissions, identity.PermUsersManage, identity.PermSettingsManage)
	if panelAccess(p, false, false) || panelAccess(p, false, true) {
		t.Fatal("second factor required")
	}
	p.TOTPEnabled = true
	if !panelAccess(p, false, true) {
		t.Fatal("admin")
	}
	p.ReadOnly = true
	if panelAccess(p, true, false) {
		t.Fatal("print session")
	}
}

func TestProbeRecovery(t *testing.T) {
	panel := new(systemPanel)
	p := probe{At: time.Now(), Database: true, Routing: true}
	panel.store(p)
	panel.store(p)
	if len(panel.incidents) != 1 || panel.incidents[0].Component != "worker" {
		t.Fatal(panel.incidents)
	}
	p.Worker = true
	p.At = p.At.Add(time.Minute)
	panel.store(p)
	if panel.incidents[0].Recovered == nil {
		t.Fatal("missing recovery")
	}
}

func TestSystemHistoryRestart(t *testing.T) {
	dir := t.TempDir()
	now := time.Now().UTC()
	a := &systemPanel{start: now.Add(-3 * time.Minute)}
	a.journal = a.history(dir)
	if a.journal == nil {
		t.Fatal("journal")
	}
	a.incidents = []incident{{Component: "worker", Since: now.Add(-time.Hour), Recovered: &now}}
	for i := range 2 {
		if err := a.persist(now.Add(time.Duration(i-1) * time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	a.journal.root.Close()
	b := new(systemPanel)
	j := b.history(dir)
	if j == nil {
		t.Fatal("journal reopen")
	}
	defer j.root.Close()
	n := 0
	for _, d := range b.days {
		n += d.Minutes
	}
	if len(b.incidents) != 1 || b.incidents[0].Recovered == nil {
		t.Fatal("recovery lost")
	}
	if n != 2 {
		t.Fatal(n)
	}
}

func TestWorkspaceControls(t *testing.T) {
	t.Parallel()
	pool := dbtest.New(t)
	ctx := t.Context()
	panel := &systemPanel{pool: pool, sessions: session.New(pool, false), ids: identity.NewService(pool, nil)}
	panel.initControls(nil, false)
	actor := identity.Principal{UserID: uuid.New(), Name: "Оператор", Permissions: []identity.Permission{identity.PermAuditView, identity.PermSettingsManage}}
	target := uuid.New()
	if _, err := pool.Exec(ctx, `INSERT INTO core.app_user (id,email,name) VALUES($1,'admin@example.com','Оператор'),($2,'user@example.com','Пользователь')`, actor.UserID, target); err != nil {
		t.Fatal(err)
	}
	input := panelCommand{Action: "options", Reason: "Ограничение очереди", Options: &workspaceOptions{ScenarioLimit: 3, RepeatPriority: 2, Announcement: "Объявление"}}
	req := httptest.NewRequestWithContext(ctx, http.MethodPost, "/admin/system/status", nil)
	resp := httptest.NewRecorder()
	if panel.confirm(resp, req, actor, input) || resp.Code != http.StatusForbidden {
		t.Fatal("password confirmation")
	}
	if !panel.execute(ctx, actor, input) || panel.execute(ctx, actor, input) {
		t.Fatal("stale revision")
	}
	var info systemInfo
	panel.readOptions(ctx, actor, &info)
	if info.Options == nil || info.Options.Revision != 1 || info.Options.ScenarioLimit != 3 || info.MailConfigured {
		t.Fatal(info.Options)
	}
	input.Options.ScenarioLimit = 21
	if input.Options.valid() {
		t.Fatal("limit")
	}
	input = panelCommand{Action: "revoke", Reason: "Завершить сеансы", ID: target.String()}
	if panel.execute(ctx, actor, input) {
		t.Fatal("users permission")
	}
	actor.Permissions = append(actor.Permissions, identity.PermUsersManage)
	c, err := panel.sessions.Load(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := panel.sessions.Login(c, target); err != nil {
		t.Fatal(err)
	}
	_, at, _ := panel.sessions.UserID(c)
	if _, _, err := panel.sessions.Commit(c); err != nil {
		t.Fatal(err)
	}
	one := input
	one.Action = "revoke_one"
	if panel.execute(ctx, actor, one) {
		t.Fatal("missing login time")
	}
	one.LoginAt = &at
	if !panel.execute(ctx, actor, one) || panel.execute(ctx, actor, one) {
		t.Fatal("revoke selected login")
	}
	c, err = panel.sessions.Load(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := panel.sessions.Login(c, target); err != nil {
		t.Fatal(err)
	}
	if _, _, err := panel.sessions.Commit(c); err != nil {
		t.Fatal(err)
	}
	if !panel.execute(ctx, actor, input) {
		t.Fatal("revoke")
	}
	if remaining, err := panel.sessions.LoginTimes(ctx, target, time.Time{}); err != nil || len(remaining) > 0 {
		t.Fatal("active sessions after revoke", err)
	}
	input.ID = actor.UserID.String()
	if panel.execute(ctx, actor, input) {
		t.Fatal("self revoke")
	}
	if after, err := panel.ids.SessionsValidAfter(ctx, target); err != nil || after.IsZero() {
		t.Fatal(after, err)
	}
	if panel.execute(ctx, actor, panelCommand{Action: "mail", MailEnabled: true}) {
		t.Fatal("mail disabled")
	}
}
