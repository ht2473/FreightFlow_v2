package app

import (
	"bytes"
	"net/http/httptest"
	"strings"
	"testing"

	"freightflow/internal/territory"
)

func TestStudyScoring(t *testing.T) {
	n := 1000
	area := 50.0
	rows := inputAreas([]territory.Row{{Name: "А", Population: &n, Warehouses: 1, EstimatedWarehouses: 1, WarehouseFloorM2: &area}, {Name: "Б", Population: &n}, {Name: "В", Population: &n, Warehouses: 1}})
	cfg := criteria{Level: "district", Norm: 100, Gap: 1}
	if !cfg.valid() {
		t.Fatal(cfg)
	}
	rankAreas(rows, cfg)
	if rows[0].Name != "Б" || *rows[0].Score != 100 || *rows[1].Score != 0 || rows[2].Score != nil || rows[2].Shortage != nil {
		t.Fatal(rows)
	}
	cfg.Demand = 2
	cfg.Gap = 0
	rankAreas(rows, cfg)
	for _, r := range rows {
		if r.Score == nil || *r.Score != 50 {
			t.Fatal(r)
		}
	}
	cfg.Gap = -1
	if cfg.valid() {
		t.Fatal("negative weight")
	}
	var out bytes.Buffer
	if err := renderEdition(&out, httptest.NewRequest("GET", "/?q=А", nil), "<b>А</b>", study{Rows: rows}, false); err != nil || strings.Contains(out.String(), "<b>А</b>") || strings.Contains(out.String(), "<td>Б</td>") {
		t.Fatal("selection", err)
	}
}
