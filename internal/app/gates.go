package app

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"freightflow/internal/identity"
	"freightflow/internal/platform/db"
	"freightflow/internal/platform/ids"
	"freightflow/internal/platform/problem"
)

// Сначала ограничиваем окрестность и число кандидатов. Условия на дороге
// выбираются именно для этих участков, а не для одноимённых улиц целиком.
const facilityApproaches = `WITH candidates AS MATERIALIZED (
 SELECT s.id,s.class,s.name,s.oneway,s.tags->>'access' AS access,s.last_seen_at,
 ST_ClosestPoint(s.geom::geography,f.point::geography)::geometry AS point,
 ST_Distance(s.geom::geography,f.point::geography) AS distance
 FROM infra.facility f JOIN network.road_segment s ON s.geom && ST_Expand(f.point,0.01)
 AND ST_DWithin(s.geom::geography,f.point::geography,500)
 WHERE f.id=$1 AND NOT s.bridge AND NOT s.tunnel AND s.layer=0
 AND s.class IN ('service','residential','unclassified','living_street','tertiary','secondary','primary')
 ORDER BY distance,s.id LIMIT 40
), nearby AS MATERIALIZED (
 SELECT * FROM (SELECT DISTINCT ON (coalesce(NULLIF(name,''),id::text)) *
 FROM candidates ORDER BY coalesce(NULLIF(name,''),id::text),distance,id) d
 ORDER BY distance,id LIMIT 4
), roads AS (
 SELECT json_agg(json_build_object('id',s.id,'class',s.class,'name',s.name,'distance',round(s.distance),
 'lon',ST_X(s.point),'lat',ST_Y(s.point),'oneway',s.oneway<>0,'access',s.access,'seen',s.last_seen_at,
 'rules',coalesce((SELECT json_agg(json_strip_nulls(json_build_object('kind',e.kind,'value',e.value,'condition',e.condition,
 'directional',e.direction<>0)) ORDER BY e.kind)
 FROM network.restriction_effective e WHERE e.segment_id=s.id),'[]'),
 'closures',(SELECT count(*) FROM operations.road_work_impact i JOIN operations.road_work w ON w.id=i.work_id
 WHERE i.segment_id=s.id AND w.state='active' AND w.closure))
 ORDER BY s.distance,s.id) AS items FROM nearby s
), gates AS (
 SELECT json_agg(json_build_object('id',g.id,'name',g.name,'instructions',g.instructions,'evidence',g.evidence,
 'lon',ST_X(g.point),'lat',ST_Y(g.point),'time',g.created_at,'revoked',g.revoked_at)
 ORDER BY g.created_at DESC) AS items FROM (
 SELECT * FROM infra.facility_gate WHERE facility_id=$1
 ORDER BY (revoked_at IS NULL) DESC,created_at DESC LIMIT 25
 ) g
)
SELECT json_build_object('roads',coalesce(roads.items,'[]'),'gates',coalesce(gates.items,'[]')) FROM roads,gates`

type gateEdit struct {
	Revoke       uuid.UUID `json:"revoke"`
	Name         string    `json:"name"`
	Evidence     string    `json:"evidence"`
	Instructions string    `json:"instructions"`
	Lon          float64   `json:"lon"`
	Lat          float64   `json:"lat"`
}

func (e *gateEdit) valid() bool {
	if e.Revoke != uuid.Nil {
		return true
	}
	e.Name = strings.TrimSpace(e.Name)
	e.Instructions = strings.TrimSpace(e.Instructions)
	e.Evidence = strings.TrimSpace(e.Evidence)
	return e.Lon >= -180 && e.Lon <= 180 && e.Lat >= -90 && e.Lat <= 90 && e.Name != "" && e.Evidence != "" &&
		!strings.ContainsRune(e.Name+e.Instructions+e.Evidence, 0) && utf8.RuneCountInString(e.Name) <= 80 &&
		utf8.RuneCountInString(e.Instructions) <= 500 && utf8.RuneCountInString(e.Evidence) <= 200
}

func (s *personal) gates(w http.ResponseWriter, r *http.Request, p identity.Principal) error {
	if !p.Has(identity.PermRegistryCurate) || p.ReadOnly || p.TokenID != nil {
		return problem.Forbidden
	}
	id, err := uuid.Parse(r.PathValue("id"))
	var edit gateEdit
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
	d.DisallowUnknownFields()
	if err != nil || id == uuid.Nil || d.Decode(&edit) != nil || d.Decode(new(any)) != io.EOF || !edit.valid() {
		return problem.BadRequest
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		action := "facility.gate_revoke"
		gate := edit.Revoke
		if gate != uuid.Nil {
			tag, e := tx.Exec(ctx, `UPDATE infra.facility_gate SET revoked_at=now(),revoked_by=$3
 WHERE facility_id=$1 AND id=$2 AND revoked_at IS NULL`, id, gate, p.UserID)
			if e != nil {
				return e
			}
			if tag.RowsAffected() != 1 {
				return problem.NotFound
			}
		} else {
			gate = ids.New()
			action = "facility.gate_add"
			var near bool
			if e := tx.QueryRow(ctx, `SELECT ST_DWithin(point::geography,ST_SetSRID(ST_Point($2,$3),4326)::geography,1500)
 FROM infra.facility WHERE id=$1 AND status='active' FOR UPDATE`, id, edit.Lon, edit.Lat).Scan(&near); e != nil {
				if errors.Is(e, pgx.ErrNoRows) {
					return problem.NotFound
				}
				return e
			}
			if !near {
				return problem.BadRequest.WithDetail("Въезд должен быть в пределах 1,5 км от точки объекта. Проверьте долготу и широту.")
			}
			var count int
			if e := tx.QueryRow(ctx, `SELECT count(*) FROM infra.facility_gate WHERE facility_id=$1 AND revoked_at IS NULL`, id).Scan(&count); e != nil {
				return e
			}
			if count >= 8 {
				return problem.Conflict.WithDetail("У объекта уже восемь въездов. Сначала отзовите устаревшие точки.")
			}
			_, e := tx.Exec(ctx, `INSERT INTO infra.facility_gate(id,facility_id,name,point,instructions,evidence,author_id)
 VALUES($1,$2,$3,ST_SetSRID(ST_Point($4,$5),4326),$6,$7,$8)`, gate, id, edit.Name, edit.Lon, edit.Lat, edit.Instructions, edit.Evidence, p.UserID)
			if e != nil {
				return e
			}
		}
		return s.ids.AuditTx(ctx, tx, &p, identity.AuditEntry{Action: action, EntityType: "facility", EntityID: id.String(), Details: map[string]any{"gateId": gate}})
	})
}
