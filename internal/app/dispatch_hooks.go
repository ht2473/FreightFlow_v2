package app

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"freightflow/internal/platform/problem"
)

func (s *personal) dispatchHooks(w http.ResponseWriter, r *http.Request, uid uuid.UUID) error {
	w.Header().Set("Content-Type", "application/json")
	ctx := r.Context()
	if r.Method == "POST" {
		var req struct {
			Space, Hook uuid.UUID
			Enabled     bool
		}
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
		d.DisallowUnknownFields()
		if d.Decode(&req) != nil || d.Decode(new(any)) != io.EOF {
			return problem.BadRequest
		}
		if req.Enabled {
			tag, err := s.pool.Exec(ctx, `INSERT INTO team.fleet_hook(webhook_id,space_id,user_id)
 SELECT w.id,m.space_id,m.user_id FROM notify.webhook w JOIN team.member m ON w.user_id=m.user_id
 WHERE m.role='owner' AND m.user_id=$1 AND w.id=$2 AND m.space_id=$3 ON CONFLICT DO NOTHING`, uid, req.Hook, req.Space)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return problem.Conflict
			}
		} else if _, err := s.pool.Exec(ctx, "DELETE FROM team.fleet_hook WHERE user_id=$1 AND webhook_id=$2 AND space_id=$3", uid, req.Hook, req.Space); err != nil {
			return err
		}
	}
	type choice struct {
		Space, Hook uuid.UUID
		Team, Name  string
		Enabled     bool
	}
	rows, err := s.pool.Query(ctx, `SELECT m.space_id,w.id,o.name||' / '||s.name,w.name,h.webhook_id IS NOT NULL
 FROM team.member m JOIN team.space s ON s.id=m.space_id JOIN team.organization o ON o.id=s.organization_id
 JOIN notify.webhook w ON w.user_id=m.user_id LEFT JOIN team.fleet_hook h ON h.space_id=m.space_id AND h.webhook_id=w.id
 WHERE m.role='owner' AND m.user_id=$1 ORDER BY o.name,s.name,w.name`, uid)
	if err != nil {
		return err
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[choice])
	if err != nil {
		return err
	}
	return json.NewEncoder(w).Encode(list)
}
