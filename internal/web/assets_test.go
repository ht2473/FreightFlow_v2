package web

import (
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

func TestSharedAssetCache(t *testing.T) {
	for _, tt := range []struct {
		path string
		want string
	}{
		{"fonts/inter-latin-wght-normal.woff2", "public, max-age=86400"},
		{"fonts/inter-cyrillic-wght-normal.woff2", "public, max-age=86400"},
		{"favicon.svg", "public, max-age=86400"},
		{"theme.js", "no-cache"},
		{"assets/app-abcd.css", "public, max-age=31536000, immutable"},
	} {
		a := assets{files: fstest.MapFS{tt.path: {Data: []byte("asset")}}}
		w := httptest.NewRecorder()
		if !a.serveStatic(w, httptest.NewRequest("GET", "/"+tt.path, nil)) || w.Code != 200 {
			t.Fatalf("missing asset %s", tt.path)
		}
		if got := w.Header().Get("Cache-Control"); got != tt.want {
			t.Errorf("%s: Cache-Control = %q, want %q", tt.path, got, tt.want)
		}
	}
}
