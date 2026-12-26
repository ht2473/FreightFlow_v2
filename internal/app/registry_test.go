package app

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"

	"freightflow/internal/platform/dbtest"
)

func TestRegistryRevisions(t *testing.T) {
	ctx := t.Context()
	db := dbtest.New(t)
	id := uuid.New()
	exec := func(q string) {
		t.Helper()
		if _, err := db.Exec(ctx, q, id); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO infra.facility(id,name,type_code,point,confidence,osm_type,osm_id,source_code)
 VALUES ($1,'А','warehouse',ST_SetSRID(ST_Point(37,55),4326),0.7,'n',1,'osm')`)
	exec("UPDATE infra.facility SET updated_at=now() WHERE id=$1")
	exec("UPDATE infra.facility SET name='Б' WHERE id=$1")
	var days []string
	if err := db.QueryRow(ctx, observationDates).Scan(&days); err != nil || len(days) == 0 {
		t.Fatal(err, days)
	}
	var data []map[string]any
	day := time.Now().UTC().Add(48 * time.Hour).Format(time.DateOnly)
	if err := db.QueryRow(ctx, registryAt, day).Scan(&data); err != nil || len(data) != 1 || data[0]["name"] != "Б" {
		t.Fatal(err, data)
	}
	exec("DELETE FROM infra.facility WHERE id=$1")
	var history []map[string]any
	if err := db.QueryRow(ctx, revisionHistory, id).Scan(&history); err != nil || len(history) != 3 || history[0]["state"] != nil {
		t.Fatal(err, history)
	}
	if err := db.QueryRow(ctx, registryAt, day).Scan(&data); err != nil || len(data) != 0 {
		t.Fatal(err, data)
	}
	var checks json.RawMessage
	if err := db.QueryRow(ctx, sourceChecks).Scan(&checks); err != nil {
		t.Fatal(err)
	}
}
