package api

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
)

func TestFleetSpec(t *testing.T) {
	h, err := SpecJSON()
	if err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/api/v1/openapi.json", nil))
	var doc struct {
		Paths      map[string]map[string]json.RawMessage
		Components struct {
			Schemas map[string]json.RawMessage
		}
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &doc); err != nil {
		t.Fatal(err)
	}
	shift := doc.Paths["/fleet/{space}/{date}"]
	if len(shift["get"]) == 0 || len(shift["post"]) == 0 || len(doc.Paths) < 2 {
		t.Fatal("incomplete OpenAPI paths")
	}
	for _, name := range []string{"FleetImportOrder", "FleetLocation"} {
		if len(doc.Components.Schemas[name]) == 0 {
			t.Fatalf("missing schema %s", name)
		}
	}
}
