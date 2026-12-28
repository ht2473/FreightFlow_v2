package app

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"freightflow/internal/identity"
	"freightflow/internal/platform/db"
	"freightflow/internal/platform/mail"
	"freightflow/internal/platform/ratelimit"
)

type controls struct {
	passwordLimit *ratelimit.Limiter
	mailer        *mail.Sender
	notices       []incident
}

func (s *systemPanel) initControls(mailer *mail.Sender, configured bool) {
	s.passwordLimit = ratelimit.New(12*time.Second, 5)
	if configured {
		s.mailer = mailer
	}
}

type workspaceOptions struct {
	ScenarioLimit, RepeatPriority int
	Announcement                  string
	Revision                      int
}

func (o workspaceOptions) valid() bool {
	return o.ScenarioLimit >= 0 && o.ScenarioLimit <= 20 && o.RepeatPriority >= 0 && o.RepeatPriority <= 4 && utf8.RuneCountInString(o.Announcement) <= 200 && o.Revision >= 0 && o.Revision < 1000000000
}

type panelCommand struct {
	LoginAt                      *time.Time
	Action, ID, Reason, Password string
	Options                      *workspaceOptions
	MailEnabled                  bool
}

func (s *systemPanel) confirm(w http.ResponseWriter, r *http.Request, p identity.Principal, in panelCommand) bool {
	switch in.Action {
	case "check", "ack", "mute":
		return true
	case "options", "revoke", "revoke_one", "retry", "mail":
	default:
		w.WriteHeader(http.StatusBadRequest)
		return false
	}
	if !s.passwordLimit.Allow(p.UserID.String()) {
		w.WriteHeader(http.StatusTooManyRequests)
		return false
	}
	if in.Password == "" || s.ids.CheckPassword(r.Context(), p.UserID, in.Password) != nil {
		_ = s.ids.Audit(r.Context(), &p, identity.AuditEntry{Action: "system.confirm_failed", EntityType: "system", Details: map[string]any{"operation": in.Action}}, identity.RequestMeta{})
		w.WriteHeader(http.StatusForbidden)
		return false
	}
	return true
}

func (s *systemPanel) execute(ctx context.Context, p identity.Principal, in panelCommand) bool {
	if in.Action != "options" && in.Action != "revoke" && in.Action != "revoke_one" && in.Action != "mail" {
		return s.command(ctx, p, in.Action, in.ID, in.Reason)
	}
	entry := identity.AuditEntry{Action: "system." + in.Action, EntityType: "system", Details: map[string]any{"reason": in.Reason}}
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		switch in.Action {
		case "options":
			if in.Options == nil || !in.Options.valid() {
				return pgx.ErrNoRows
			}
			o := *in.Options
			o.Announcement = strings.TrimSpace(o.Announcement)
			o.Revision++
			tag, err := tx.Exec(ctx, `INSERT INTO core.setting (key,value,updated_by)
    SELECT 'workspace',$1::jsonb,$2::uuid WHERE $3::int=0 OR EXISTS(SELECT 1 FROM core.setting WHERE key='workspace')
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now(),updated_by=excluded.updated_by
    WHERE coalesce((setting.value->>'Revision')::int,0)=$3`, o, p.UserID, in.Options.Revision)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 1 {
				return pgx.ErrNoRows
			}
			entry.EntityID = "workspace"
			entry.Details["limit"] = o.ScenarioLimit
			entry.Details["repeat_priority"] = o.RepeatPriority
			entry.Details["announcement"] = o.Announcement != ""
			entry.Details["revision"] = o.Revision
		case "revoke", "revoke_one":
			uid, err := uuid.Parse(in.ID)
			if err != nil || uid == p.UserID || !p.Has(identity.PermUsersManage) {
				return pgx.ErrNoRows
			}
			entry.EntityType = "user"
			entry.EntityID = uid.String()
			if (in.Action == "revoke_one") != (in.LoginAt != nil) {
				return pgx.ErrNoRows
			}
			var active bool
			if err := tx.QueryRow(ctx, `SELECT status='active' FROM core.app_user WHERE id=$1 FOR UPDATE`, uid).Scan(&active); err != nil {
				return err
			}
			if !active {
				return pgx.ErrNoRows
			}
			if err := s.sessions.RevokeLogins(ctx, tx, uid, in.LoginAt); err != nil {
				return err
			}
			if in.LoginAt != nil {
				entry.Details["login_at"] = *in.LoginAt
				break
			}
			tag, err := tx.Exec(ctx, `UPDATE core.app_user SET sessions_revoked_at=now(),updated_at=now() WHERE id=$1 AND status='active'`, uid)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 1 {
				return pgx.ErrNoRows
			}
			entry.Details["scope"] = "all"
		case "mail":
			if in.MailEnabled && s.mailer == nil {
				return pgx.ErrNoRows
			}
			key := "system.mail." + p.UserID.String()
			if in.MailEnabled {
				if _, err := tx.Exec(ctx, `INSERT INTO core.setting(key,value,updated_by) VALUES($1,'true'::jsonb,$2) ON CONFLICT(key) DO UPDATE SET updated_at=now(),value='true'::jsonb,updated_by=excluded.updated_by`, key, p.UserID); err != nil {
					return err
				}
			} else if _, err := tx.Exec(ctx, `DELETE FROM core.setting WHERE key=$1 AND updated_by=$2`, key, p.UserID); err != nil {
				return err
			}
			entry.EntityID = "mail"
			entry.Details["enabled"] = in.MailEnabled
		}
		entry.Details["result"] = "ok"
		return s.ids.AuditTx(ctx, tx, &p, entry)
	})
	return err == nil
}

func (s *systemPanel) readOptions(ctx context.Context, p identity.Principal, info *systemInfo) {
	var options workspaceOptions
	info.MailConfigured = s.mailer != nil
	if err := s.pool.QueryRow(ctx, `SELECT coalesce((SELECT value FROM core.setting WHERE key='workspace'),'{}'::jsonb),
 EXISTS(SELECT 1 FROM core.setting WHERE key=$1 AND value='true'::jsonb)`, "system.mail."+p.UserID.String()).Scan(&options, &info.MailEnabled); err == nil {
		info.Options = &options
	}
}

func (s *systemPanel) notice(w http.ResponseWriter, r *http.Request, p identity.Principal) {
	var out struct {
		Announcement string
		Incidents    int
	}
	if err := s.pool.QueryRow(r.Context(), `SELECT coalesce((SELECT value->>'Announcement' FROM core.setting WHERE key='workspace'),'')`).Scan(&out.Announcement); err != nil {
		if r.Context().Err() == context.Canceled {
			return
		}
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	if panelAccess(p, s.dev, false) {
		s.mu.Lock()
		for _, i := range s.incidents {
			if i.Recovered == nil && i.Acknowledged == nil && (i.MutedUntil == nil || time.Now().After(*i.MutedUntil)) {
				out.Incidents++
			}
		}
		s.mu.Unlock()
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(out)
}

func (s *systemPanel) enqueueNotice(i incident) {
	if s.mailer != nil && len(s.notices) < 24 {
		s.notices = append(s.notices, i)
	}
}

// Получатели выбираются при отправке, с повторной проверкой действующих прав.
func (s *systemPanel) notify(parent context.Context) {
	s.mu.Lock()
	items := s.notices
	s.notices = nil
	s.mu.Unlock()
	if len(items) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(parent, 8*time.Second)
	defer cancel()
	rows, err := s.pool.Query(ctx, `SELECT updated_by FROM core.setting WHERE key='system.mail.'||updated_by::text AND value='true'::jsonb`)
	if err != nil {
		return
	}
	recipients, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return
	}
	var body strings.Builder
	labels := map[string]string{"database": "База данных", "routing": "Маршрутизация", "worker": "Очередь", "reports": "Расписания отчётов"}
	for _, i := range items {
		state, at := "Сбой", i.Since
		if i.Recovered != nil {
			state = "Восстановлено"
			at = *i.Recovered
		}
		body.WriteString(labels[i.Component] + " · " + state + " · " + at.UTC().Format(time.RFC3339) + "\n")
	}
	for _, id := range recipients {
		actor, err := s.ids.Principal(ctx, id)
		if err != nil || !panelAccess(actor, s.dev, true) {
			continue
		}
		if err := s.mailer.Send(ctx, mail.Message{To: actor.Email, Subject: "FreightFlow · состояние системы", Text: body.String()}); err != nil {
			_ = s.ids.Audit(ctx, nil, identity.AuditEntry{Action: "system.mail_failed", EntityType: "system", EntityID: "mail"}, identity.RequestMeta{})
		}
	}
}

func (s *systemPanel) listSessions(w http.ResponseWriter, r *http.Request, p identity.Principal) {
	uid, err := uuid.Parse(r.URL.Query().Get("sessions"))
	if err != nil || uid == p.UserID || !p.Has(identity.PermUsersManage) || !p.Has(identity.PermSettingsManage) {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	after, err := s.ids.SessionsValidAfter(r.Context(), uid)
	if err != nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	list, err := s.sessions.LoginTimes(r.Context(), uid, after)
	if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(list)
}
