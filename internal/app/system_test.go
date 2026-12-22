package app

import (
	"testing"
	"time"

	"freightflow/internal/identity"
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
