package routing

import (
	"context"
	"errors"
	"math"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/paulmach/orb"
	"github.com/paulmach/orb/geo"
)

// FlowNetwork содержит только пути между центрами грузообразования.
// Массив дуг хранит прямое и обратное направления раздельно.
type FlowNetwork struct {
	Version  int        `json:"version"`
	BuiltAt  time.Time  `json:"builtAt"`
	Profile  string     `json:"profile"`
	Zones    []flowZone `json:"zones"`
	Links    []flowLink `json:"links"`
	Excluded []string   `json:"excluded"`
}

type flowZone struct {
	Node       int32     `json:"node"`
	Name       string    `json:"name"`
	Facilities int       `json:"facilities"`
	Buildings  float64   `json:"buildings"`
	Point      orb.Point `json:"point"`
	Offset     float64   `json:"offset"`
}

type flowLink struct {
	From    int32       `json:"from"`
	To      int32       `json:"to"`
	Local   bool        `json:"local"`
	Line    [][]float64 `json:"line"`
	ID      int32       `json:"id"`
	Name    string      `json:"name"`
	KM      float64     `json:"km"`
	Minutes float64     `json:"minutes"`
	Lanes   int         `json:"lanes"`
	Point   orb.Point   `json:"point"`
}

// LoadFlowNetwork читает готовый граф. На повторном обходе штрафуем рёбра
// первого дерева путей, чтобы получить кандидатов для объезда.
func LoadFlowNetwork(ctx context.Context, pool *pgxpool.Pool) (*FlowNetwork, error) {
	var count, narcs int
	out := &FlowNetwork{Excluded: []string{}}
	err := pool.QueryRow(ctx, `SELECT v.id,v.built_at,p.name,v.nodes,v.arcs FROM network.graph_version v
 JOIN ref.vehicle_profile p ON p.code=v.profile_code WHERE v.id=network.current_graph()`).Scan(&out.Version, &out.BuiltAt, &out.Profile, &count, &narcs)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && (count < 2 || narcs < 2)) {
		return nil, ErrNoAnalysis
	}
	if err != nil {
		return nil, err
	}
	rows, err := pool.Query(ctx, `SELECT coalesce(a.short_name,a.name),count(f.id),coalesce(sum(f.building_area_m2),0),
 coalesce(avg(ST_X(f.point)),0),coalesce(avg(ST_Y(f.point)),0)
 FROM territory.admin_area a LEFT JOIN infra.facility f ON a.id=f.okrug_id AND f.status='active'
 WHERE a.kind='okrug' GROUP BY a.id ORDER BY 1,a.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var z flowZone
		if err := rows.Scan(&z.Name, &z.Facilities, &z.Buildings, &z.Point[0], &z.Point[1]); err != nil {
			return nil, err
		}
		out.Zones = append(out.Zones, z)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out.Zones) < 2 || len(out.Zones) > 32 {
		return nil, ErrNoAnalysis
	}
	g, pts, err := flowGraph(ctx, pool, out.Version, count, narcs)
	if err != nil {
		return nil, err
	}
	nodes := out.bind(g, pts)
	if len(nodes) < 2 {
		return nil, ErrNoAnalysis
	}
	selected, err := g.flowPaths(ctx, nodes)
	if err != nil {
		return nil, err
	}
	if err = out.describe(ctx, pool, selected); err != nil {
		return nil, err
	}
	return out, nil
}

func flowGraph(ctx context.Context, pool *pgxpool.Pool, version, count, narcs int) (*Digraph, []orb.Point, error) {
	rows, err := pool.Query(ctx, `SELECT id,ST_X(point),ST_Y(point) FROM network.graph_node WHERE version_id=$1`, version)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	pts := make([]orb.Point, count)
	for rows.Next() {
		var id int
		var p orb.Point
		if err := rows.Scan(&id, &p[0], &p[1]); err != nil {
			return nil, nil, err
		}
		if id < 0 || id >= count {
			return nil, nil, ErrNoAnalysis
		}
		pts[id] = p
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}
	arcs := make([]arc, 0, narcs)
	edges, err := pool.Query(ctx, `SELECT id,from_node,to_node,minutes,forward,backward,destination FROM network.graph_edge
 WHERE version_id=$1 AND (forward OR backward) AND length_m>0 ORDER BY id`, version)
	if err != nil {
		return nil, nil, err
	}
	defer edges.Close()
	for edges.Next() {
		var id, from, to int32
		var minutes float64
		var f, b, local bool
		if err := edges.Scan(&id, &from, &to, &minutes, &f, &b, &local); err != nil {
			return nil, nil, err
		}
		if from < 0 || to < 0 || int(from) >= count || int(to) >= count || id < 0 || id == math.MaxInt32 {
			return nil, nil, ErrNoAnalysis
		}
		if local {
			minutes *= destinationPenalty
		}
		cost := max(1, int64(math.Round(minutes*600)))
		// Знак отличает направления, номер 0 в базе кодируем единицей.
		if f {
			arcs = append(arcs, arc{from, to, id + 1, cost})
		}
		if b {
			arcs = append(arcs, arc{to, from, -id - 1, cost})
		}
	}
	if err := edges.Err(); err != nil {
		return nil, nil, err
	}
	return newDigraph(count, arcs), pts, nil
}

func (out *FlowNetwork) bind(g *Digraph, pts []orb.Point) []int32 {
	grid := newNodeGrid(pts, g.inLargest())
	var nodes []int32
	var included []flowZone
	for _, z := range out.Zones {
		n := grid.nearest(z.Point, 5000)
		if z.Facilities == 0 || n < 0 || slices.Contains(nodes, n) {
			out.Excluded = append(out.Excluded, z.Name)
			continue
		}
		z.Offset = math.Round(geo.Distance(z.Point, pts[n]))
		z.Point = pts[n]
		z.Node = n
		included = append(included, z)
		nodes = append(nodes, n)
	}
	out.Zones = included
	return nodes
}

func (g *Digraph) flowPaths(ctx context.Context, nodes []int32) (map[int32]int, error) {
	ids := map[int32]int{}
	previous := make([]int32, g.n)
	dist := make([]int64, g.n)
	penalty := make([]bool, len(g.arcs))
	var heap distHeap
	for _, start := range nodes {
		clear(penalty)
		for range 2 {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			for v := range dist {
				dist[v] = math.MaxInt64
			}
			dist[start] = 0
			heap.push(0, start)
			for heap.len() > 0 {
				d, v := heap.pop()
				if d != dist[v] {
					continue
				}
				for _, idx := range g.outArcs[g.outOff[v]:g.outOff[v+1]] {
					a := g.arcs[idx]
					next := d + a.cost
					if penalty[idx] {
						next += a.cost
					}
					if next < dist[a.to] {
						dist[a.to], previous[a.to] = next, idx
						heap.push(next, a.to)
					}
				}
			}
			for _, end := range nodes {
				if start == end || dist[end] == math.MaxInt64 {
					continue
				}

				for n := end; n != start; {
					idx := previous[n]
					penalty[idx] = true
					a := g.arcs[idx]
					if _, ok := ids[a.edge]; !ok {
						ids[a.edge] = len(ids)
					}
					n = a.from
				}
			}
		}
	}
	return ids, nil
}

// Длина и время одинаковы в обоих направлениях, поток учитывается раздельно.
func (out *FlowNetwork) describe(ctx context.Context, pool *pgxpool.Pool, ids map[int32]int) error {
	edges := make([]int32, 0, len(ids))
	for id := range ids {
		edges = append(edges, max(id, -id)-1)
	}
	rows, err := pool.Query(ctx, `SELECT e.id,coalesce(nullif(s.name,''),s.ref,''),e.length_m/1000.0,e.minutes,
 CASE WHEN s.oneway=0 AND s.lanes>0 THEN greatest(1,s.lanes/2) ELSE coalesce(s.lanes,0) END,
 ST_X(p), ST_Y(p), e.from_node, e.to_node, e.destination,
        ST_AsGeoJSON(ST_SimplifyPreserveTopology(e.geom, 0.00004), 6)::jsonb->'coordinates'
 FROM network.graph_edge e LEFT JOIN network.road_segment s ON s.id=e.segment_id
 CROSS JOIN LATERAL ST_LineInterpolatePoint(e.geom,0.5) AS points(p)
 WHERE e.version_id=$1 AND e.id=ANY($2)`, out.Version, edges)
	if err != nil {
		return err
	}
	defer rows.Close()
	out.Links = make([]flowLink, len(ids))
	var found int
	for rows.Next() {
		var id int32
		var link flowLink
		if err := rows.Scan(&id, &link.Name, &link.KM, &link.Minutes, &link.Lanes,
			&link.Point[0], &link.Point[1], &link.From, &link.To, &link.Local, &link.Line); err != nil {
			return err
		}
		for _, signed := range []int32{id + 1, -id - 1} {
			if index, ok := ids[signed]; ok {
				if signed < 0 {
					link.From, link.To = link.To, link.From
					link.Line = slices.Clone(link.Line)
					slices.Reverse(link.Line)
				}
				link.ID = signed
				out.Links[index] = link
				found++
			}
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if found != len(ids) || found == 0 {
		return ErrNoAnalysis
	}
	return nil
}
