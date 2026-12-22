package web

import (
	"net/http"
	"net/url"
	"strings"
	"testing"

	"freightflow/internal/identity"
)

func TestDisplayVersion(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{
		"v1.0.0":           "1.0.0",
		"v12.34.56":        "12.34.56",
		"1.0.0":            "1.0.0",
		"v1.1.0-rc.1":      "v1.1.0-rc.1",
		"v1.0.0-2-gabcdef": "v1.0.0-2-gabcdef",
		"v1.0.0-dirty":     "v1.0.0-dirty",
		"dev":              "dev",
	} {
		if got := displayVersion(in); got != want {
			t.Errorf("displayVersion(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestAboutReleaseVersion(t *testing.T) {
	t.Parallel()
	f := newFixture(t, func(d *Deps) { d.Version = "v1.0.0" })
	f.user(t, "viewer@example.com", identity.RoleViewer)
	c := f.client(t)
	resp, _ := post(t, c, f.srv.URL+"/login", url.Values{
		"email": {"viewer@example.com"}, "password": {testPassword}, "next": {"/help/about"},
	})
	expectRedirect(t, resp, "/help/about")
	resp, body := get(t, c, f.srv.URL+"/help/about")
	if resp.StatusCode != http.StatusOK || !strings.Contains(body, "<dt>Версия</dt><dd>1.0.0</dd>") {
		t.Errorf("about: status %d, want release version 1.0.0", resp.StatusCode)
	}
}

func TestGuideAccess(t *testing.T) {
	t.Parallel()
	actor := identity.Principal{Permissions: []identity.Permission{identity.PermMapView}}
	paths := map[string]bool{}
	for _, group := range guide {
		for _, entry := range visibleSections(group, actor) {
			paths[entry.Path] = true
		}
	}
	if !paths["/map"] || !paths["/profile"] || paths["/admin/system"] || paths["/data"] {
		t.Fatal(paths)
	}
}
