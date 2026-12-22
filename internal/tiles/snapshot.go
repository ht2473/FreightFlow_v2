package tiles

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"freightflow/internal/identity"
)

// Снимок для сравнения по запросу. Возвращаем обе выборки из одного состояния БД.
// Потеря записи в новой выборке сама по себе не подтверждает её удаление.
func (h *Handler) snapshot(w http.ResponseWriter, r *http.Request) {
	p, ok := h.d.Auth.Principal(r)
	if !ok {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	if !p.Has(identity.PermMapView) || r.Header.Get("X-FreightFlow-Action") != "snapshot" {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	var ring [][]float64
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 96<<10)).Decode(&ring); err != nil || !validRing(ring) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	shape, err := json.Marshal(map[string]any{"type": "Polygon", "coordinates": [][][]float64{ring}})
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	var data []byte
	err = h.d.Data.pool.QueryRow(ctx, `
 WITH g AS MATERIALIZED (SELECT geom FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326) geom) p
   WHERE ST_IsValid(geom) AND ST_Area(geom::geography) BETWEEN 1 AND 2500000000),
 entries AS (
  SELECT 'f:'||f.id AS key, coalesce(f.name,f.type_code) AS label,
    concat_ws(' · ',f.type_code,coalesce(f.building_area_m2::text,'—')||' м²',ST_AsText(f.point,6)) AS value
    FROM infra.facility f,g WHERE f.status='active' AND ST_Intersects(f.point,g.geom)
  UNION ALL
  SELECT 'r:'||s.osm_id||':'||r.kind||':'||r.direction, coalesce(s.name,s.ref,'OSM '||s.osm_id::text),
    string_agg(concat_ws(' ', r.raw, r.condition, r.origin),', ' ORDER BY r.raw,r.condition,r.origin)
    FROM network.road_segment s JOIN network.restriction r ON s.id=r.segment_id,g
    WHERE ST_Intersects(s.geom,g.geom) AND r.kind IN ('hgv_ban','motor_vehicle_ban','maxweight','maxaxleload','maxheight','maxwidth','maxlength')
    GROUP BY s.id,r.kind,r.direction
  LIMIT 5001)
 SELECT json_build_object('valid',EXISTS(SELECT FROM g),'at',now(),'items',
   coalesce(json_agg(entries),'[]'::json)) FROM entries`, string(shape)).Scan(&data)
	if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	_, _ = w.Write(data)
}

func validRing(ring [][]float64) bool {
	if len(ring) < 4 || len(ring) > 2000 {
		return false
	}
	for _, pt := range ring {
		if len(pt) != 2 || pt[0] < -180 || pt[0] > 180 || pt[1] < -85 || pt[1] > 85 {
			return false
		}
	}
	end := ring[len(ring)-1]
	return ring[0][0] == end[0] && ring[0][1] == end[1]
}
