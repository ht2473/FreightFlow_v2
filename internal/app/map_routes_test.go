package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestMapBookmarksAndTiles(t *testing.T) {
	mux := http.NewServeMux()
	handler := func(name string) http.HandlerFunc {
		return func(w http.ResponseWriter, _ *http.Request) { w.Header().Set("Handler", name) }
	}
	mountWebRoutes(mux, handler("page"), handler("tiles"))
	for path, want := range map[string]string{
		"/map": "page", "/map/": "page", "/map?c=37.62%2C55.75&z=9.6": "page", "/map/basemap.json": "tiles", "/tiles/1/1/1": "tiles", "/api-docs": "page",
	} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != 200 || rec.Header().Get("Handler") != want {
			t.Errorf("%s: %d %v", path, rec.Code, rec.Header())
		}
	}
}
