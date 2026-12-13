package report

import (
	"testing"
	"time"

	"freightflow/internal/platform/dbtest"
)

func TestRoadworkDates(t *testing.T) {
	pool := dbtest.New(t)
	_, err := pool.Exec(t.Context(), `
 INSERT INTO operations.road_work(id,mos_dataset,mos_global_id,kind,title,period,geom,state,content_hash,source_code,snapshot_id,actual_start,planned_end)
 SELECT gen_random_uuid(),2527,n,'closure','test',p,ST_SetSRID(ST_Point(37.6,55.7),4326),'active','test','mos_traffic_closures',gen_random_uuid(),a,b
 FROM (VALUES
 (99801,tstzrange('2024-11-25 21:00+00','2027-09-14 21:00+00'),null::date,null::date),
 (99802,tstzrange('2025-05-19 21:00+00',null),'2025-05-20','2025-04-14')
 ) AS x(n,p,a,b)`)
	if err != nil {
		t.Fatal(err)
	}
	d, err := (&Service{pool: pool}).RoadworksData(t.Context(), nil, 14)
	if err != nil {
		t.Fatal(err)
	}
	seen := 0
	for _, w := range d.Works {
		switch w.SourceID {
		case "99801":
			seen++
			if w.Start == nil || w.End == nil || w.Start.Format(time.DateOnly) != "2024-11-26" || w.End.Format(time.DateOnly) != "2027-09-14" {
				t.Fatalf("range %v %v", w.Start, w.End)
			}
		case "99802":
			seen++
			if w.Start == nil || w.Start.Format(time.DateOnly) != "2025-05-20" || w.End != nil {
				t.Fatalf("open %v %v", w.Start, w.End)
			}
		}
	}
	if seen != 2 {
		t.Fatalf("found %d works", seen)
	}
}
