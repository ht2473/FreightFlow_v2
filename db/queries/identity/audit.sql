-- name: InsertAudit :exec
INSERT INTO core.audit_log (id, actor_id, actor_label, action, entity_type, entity_id, ip, user_agent, details)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);

-- name: ListAudit :many
SELECT * FROM core.audit_log
WHERE (sqlc.narg(actor_id)::uuid IS NULL OR actor_id = sqlc.narg(actor_id))
  AND (sqlc.narg(action)::text IS NULL OR action = sqlc.narg(action))
  AND (sqlc.narg(before_id)::uuid IS NULL OR id < sqlc.narg(before_id))
  AND (sqlc.narg(since_at)::timestamptz IS NULL OR at >= sqlc.narg(since_at))
  AND (sqlc.narg(until_at)::timestamptz IS NULL OR at < sqlc.narg(until_at))
  AND (NOT @failures_only::boolean OR right(action, 6) = 'failed')
  AND (@action_group::text = '' OR split_part(action, '.', 1) = @action_group)
  AND (@needle::text = '' OR strpos(lower(concat_ws(' ', id::text, actor_label, actor_id::text, entity_type,
       entity_id, host(ip), action, details->>'email', details->>'run', details->>'source')), lower(@needle)) > 0)
ORDER BY id DESC
LIMIT @lim;
