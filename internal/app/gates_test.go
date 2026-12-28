package app

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"

	"freightflow/internal/identity"
	"freightflow/internal/platform/dbtest"
)

func TestGateInput(t *testing.T) {
	v := gateEdit{Lon: 37.5, Lat: 55.7, Name: " Ворота ", Evidence: "Схема"}
	if !v.valid() || v.Name != "Ворота" {
		t.Fatal(v)
	}
	v.Lat = 91
	if v.valid() {
		t.Fatal("широта за пределами диапазона")
	}
	v.Lat = 55.7
	v.Evidence = " "
	if v.valid() {
		t.Fatal("нет источника")
	}
}

func TestFacilityApproaches(t *testing.T) {
	ctx := t.Context()
	pool := dbtest.New(t)
	svc := &personal{pool: pool, ids: identity.NewService(pool, nil)}
	p := identity.Principal{UserID: uuid.New(), Permissions: []identity.Permission{identity.PermMapView}}
	id := uuid.New()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := pool.Exec(ctx, q, args...); e != nil {
			t.Fatal(e)
		}
	}
	exec("INSERT INTO core.app_user (id,name,email) VALUES ($1,'Редактор','curator@example.org')", p.UserID)
	exec(`INSERT INTO infra.facility(id,name,type_code,point,confidence,osm_type,osm_id,source_code)
 VALUES ($1,'Объект','warehouse',ST_SetSRID(ST_Point(37,55),4326),0.7,'n',1,'osm')`, id)
	exec(`INSERT INTO network.road_segment(id,osm_id,class,name,length_m,geom,source_code,bridge)
 SELECT gen_random_uuid(),i,'service','Проезд '||i,110,ST_GeomFromText('LINESTRING(37.0005 55.001,37.0005 54.999)',4326),'osm',i=2
 FROM generate_series(1,2) i`)
	exec(`INSERT INTO network.restriction(id,segment_id,kind,value,raw,origin,source_code)
 SELECT gen_random_uuid(),id,'maxheight',3.3,'3.3','osm','osm' FROM network.road_segment WHERE osm_id=1`)
	add := func(v gateEdit, ok bool) {
		t.Helper()
		body, e := json.Marshal(v)
		if e != nil {
			t.Fatal(e)
		}
		r := httptest.NewRequest("POST", "/api/registry/gates/"+id.String(), bytes.NewReader(body))
		r.SetPathValue("id", id.String())
		err := svc.gates(httptest.NewRecorder(), r, p)
		if (err == nil) != ok {
			t.Fatalf("ожидали успех %v, ошибка %v", ok, err)
		}
	}
	v := gateEdit{Lon: 37.0001, Lat: 55, Name: "КПП", Evidence: "План"}
	add(v, false)
	p.Permissions = append(p.Permissions, identity.PermRegistryCurate)
	add(v, true)
	add(v, false)
	v.Name = "Далеко"
	v.Lat = 55.2
	add(v, false)
	type result struct {
		Gates []struct {
			ID      uuid.UUID
			Revoked *string
		}
		Roads []struct {
			Name  string
			Rules []struct {
				Kind  string
				Value float64
			}
		}
	}
	read := func() result {
		t.Helper()
		var a result
		if err := pool.QueryRow(ctx, facilityApproaches, id).Scan(&a); err != nil {
			t.Fatal(err)
		}
		return a
	}
	a := read()
	if len(a.Gates) != 1 || len(a.Roads) != 1 || a.Roads[0].Name != "Проезд 1" || len(a.Roads[0].Rules) != 1 || a.Roads[0].Rules[0].Value != 3.3 {
		t.Fatal(a)
	}
	add(gateEdit{Revoke: a.Gates[0].ID}, true)
	if read().Gates[0].Revoked == nil {
		t.Fatal("отзыв не сохранился")
	}
}
