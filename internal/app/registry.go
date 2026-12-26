package app

import (
	"context"
	"encoding/json"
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
	case "checks":
		if !p.Has(identity.PermDataManage) {
			return problem.Forbidden
		}
		query = sourceChecks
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
