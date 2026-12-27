package routing

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/paulmach/orb"

	"freightflow/internal/platform/dbtest"
)

func TestFlowPaths(t *testing.T) {
	g := newDigraph(4, []arc{{0, 1, 1, 10}, {1, 2, 2, 10}, {0, 2, 3, 35}, {2, 0, -3, 20}})
	var result FlowNetwork
	result.Zones = []flowZone{{Name: "A", Facilities: 1, Point: orb.Point{37, 55}}, {Name: "B", Facilities: 5, Point: orb.Point{37.2, 55}}, {Name: "C", Facilities: 1, Point: orb.Point{38, 56}}, {Name: "D", Facilities: 0}}
	nodes := result.bind(g, []orb.Point{{37, 55}, {37.1, 55}, {37.2, 55}, {38, 56}})
	if !slices.Equal(nodes, []int32{0, 2}) || !slices.Equal(result.Excluded, []string{"C", "D"}) {
		t.Fatalf("nodes %v, exclusions %v", nodes, result.Excluded)
	}
	ids, err := g.flowPaths(t.Context(), nodes)
	if err != nil {
		t.Fatal(err)
	}
	if len(ids) != 4 || ids[3] == ids[-3] {
		t.Fatalf("expected the detour and its opposite direction, got %v", ids)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := g.flowPaths(ctx, nodes); err == nil {
		t.Error("expected cancellation")
	}
}

func TestFlowNetwork(t *testing.T) {
	pool := dbtest.New(t)
	ctx := t.Context()
	if _, err := LoadFlowNetwork(ctx, pool); !errors.Is(err, ErrNoAnalysis) {
		t.Fatalf("missing graph: %v", err)
	}
	_, err := pool.Exec(ctx, `
 INSERT INTO network.graph_version(id,profile_code,network_version,nodes,edges,arcs,largest_component,accuracy,duration_ms)
 VALUES (1,'truck_12',1,2,1,2,1,'{}',1);
 INSERT INTO network.graph_node(version_id,id,point)
 VALUES(1,0,ST_SetSRID(ST_Point(37.6,55.7),4326)),(1,1,ST_SetSRID(ST_Point(37.61,55.7),4326));
 INSERT INTO network.road_segment (id,osm_id,class,name,length_m,geom,source_code,lanes)
 VALUES (uuidv7(),1,'primary','Улица',630,ST_GeomFromText('LINESTRING(37.6 55.7,37.61 55.7)',4326),'osm',4);
 INSERT INTO network.graph_edge(version_id,id,segment_id,from_node,to_node,length_m,minutes,forward,backward,geom)
 SELECT 1,0,id,0,1,length_m,2,true,true,geom FROM network.road_segment;
 INSERT INTO territory.admin_area(id,kind,admin_level,name,osm_id,geom,area_km2,source_code)
 SELECT uuidv7(),'okrug',5,id::text,id,ST_Multi(ST_Buffer(point,0.001)),1,'osm' FROM network.graph_node;
 INSERT INTO infra.facility(id,type_code,point,confidence,osm_type,osm_id,source_code,okrug_id)
 SELECT uuidv7(),'warehouse',n.point,0.9,'N',n.id,'osm',a.id FROM network.graph_node n JOIN territory.admin_area a ON n.id=a.osm_id;
 `)
	if err != nil {
		t.Fatal(err)
	}
	net, err := LoadFlowNetwork(ctx, pool)
	if err != nil {
		t.Fatal(err)
	}
	if len(net.Zones) != 2 || len(net.Links) != 2 || net.Links[0].Lanes != 2 || net.Links[1].Line[0][0] != 37.61 || net.Links[0].Line[0][0] != 37.6 {
		t.Fatalf("network %+v", net)
	}
}
