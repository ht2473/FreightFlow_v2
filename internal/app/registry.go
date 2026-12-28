package app

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"github.com/google/uuid"

	"freightflow/internal/identity"
	"freightflow/internal/platform/problem"
)

const observationDates = `SELECT coalesce(json_agg(d ORDER BY d),'[]') FROM
 (SELECT DISTINCT (changed_at AT TIME ZONE 'Europe/Moscow')::date d FROM infra.facility_revision) t`

const registryAt = `WITH versions AS (
 SELECT DISTINCT ON (facility_id) facility_id, state FROM infra.facility_revision
 WHERE changed_at < (($1::date + 1)::timestamp AT TIME ZONE 'Europe/Moscow')
 ORDER BY facility_id, changed_at DESC
)
SELECT coalesce(json_agg(state || jsonb_build_object('id',facility_id) ORDER BY facility_id),'[]')
FROM versions WHERE state->>'status'='active'`

const revisionHistory = `SELECT coalesce(json_agg(jsonb_build_object('at',changed_at,'state',state)
 ORDER BY changed_at DESC),'[]') FROM infra.facility_revision WHERE facility_id=$1`

const sourceChecks = `WITH runs AS (
 SELECT DISTINCT ON (source_code) source_code,id FROM ingest.run
 WHERE status IN ('succeeded','failed') ORDER BY source_code,queued_at DESC
)
SELECT coalesce(json_object_agg(source_code,result),'{}') FROM (
 SELECT source_code,json_build_object('total',count(*),'failed',count(*) FILTER(WHERE NOT passed),
 'critical',count(*) FILTER(WHERE NOT passed AND severity='critical')) result
 FROM runs JOIN ingest.quality_check q ON q.run_id=runs.id GROUP BY source_code
) checks`

func (s *personal) registry(w http.ResponseWriter, r *http.Request, p identity.Principal) error {
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	query := observationDates
	var args []any
	switch r.PathValue("section") {
	case "dates":
	case "approaches":
		id, err := uuid.Parse(r.URL.Query().Get("id"))
		if err != nil || id == uuid.Nil {
			return problem.BadRequest
		}
		query = facilityApproaches
		args = []any{id}
	case "checks":
		if !p.Has(identity.PermDataManage) {
			return problem.Forbidden
		}
		query = sourceChecks
	case "watch":
		query = `SELECT coalesce(json_agg(json_build_object('id', f.id, 'title', coalesce(nullif(f.name,''),f.official_address,f.address,f.type_code),'address',coalesce(nullif(f.official_address,''),f.address)) ORDER BY w.created_at DESC),'[]')
 FROM notify.facility_watch w JOIN infra.facility f ON f.id=w.facility_id WHERE user_id=$1`
		args = []any{p.UserID}
	case "history":
		id, err := uuid.Parse(r.URL.Query().Get("id"))
		if err != nil {
			return problem.BadRequest
		}
		query = revisionHistory
		args = []any{id}
	case "snapshot":
		date := r.URL.Query().Get("day")
		if _, err := time.Parse(time.DateOnly, date); err != nil {
			return problem.BadRequest
		}
		query = registryAt
		args = []any{date}
	default:
		return problem.BadRequest
	}
	var data json.RawMessage
	if err := s.pool.QueryRow(ctx, query, args...).Scan(&data); err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json")
	_, err := w.Write(data)
	return err
}

func (s *personal) watch(w http.ResponseWriter, r *http.Request, uid uuid.UUID) error {
	id, err := uuid.Parse(r.PathValue("id"))
	var enabled *bool
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64))
	if err != nil || d.Decode(&enabled) != nil || enabled == nil || d.Decode(new(any)) != io.EOF {
		return problem.BadRequest
	}
	if !*enabled {
		_, err = s.pool.Exec(r.Context(), "DELETE FROM notify.facility_watch WHERE user_id=$1 AND facility_id=$2", uid, id)
		return err
	}
	var found bool
	err = s.pool.QueryRow(r.Context(), `WITH target AS (SELECT id FROM infra.facility WHERE id=$2 FOR KEY SHARE),
 added AS (INSERT INTO notify.facility_watch(user_id,facility_id) SELECT $1,id FROM target ON CONFLICT DO NOTHING)
 SELECT EXISTS (SELECT FROM target)`, uid, id).Scan(&found)
	if err == nil && !found {
		return problem.NotFound
	}
	return err
}
