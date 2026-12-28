package app

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"freightflow/internal/identity"
	"freightflow/internal/platform/mail"
	"freightflow/internal/platform/problem"
	"freightflow/internal/platform/session"
	"freightflow/internal/territory"
)

type personal struct {
	pdfCDP          string
	areas           *territory.Service
	pool            *pgxpool.Pool
	sessions        *session.Manager
	ids             *identity.Service
	mailer          *mail.Sender
	configured, dev bool
}
type material struct {
	ID       uuid.UUID `json:"id"`
	Folder   string    `json:"folder"`
	Title    string    `json:"title"`
	Kind     string    `json:"kind"`
	Href     string    `json:"href"`
	Note     string    `json:"note"`
	Passport string    `json:"passport"`
	Updated  time.Time `json:"updated"`
}
type edit struct {
	Action string    `json:"action"`
	ID     uuid.UUID `json:"id"`
	Folder string    `json:"folder"`
	Name   string    `json:"name"`
	Item   material  `json:"item"`
}

func (s *personal) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	ctx := r.Context()
	uid, at, ok := s.sessions.UserID(ctx)
	if !ok {
		problem.Write(w, r, problem.Unauthorized)
		return
	}
	valid, err := s.ids.SessionsValidAfter(ctx, uid)
	if err != nil || at.Before(valid.Add(-time.Second)) {
		problem.Write(w, r, problem.Unauthorized)
		return
	}
	p, err := s.ids.Principal(ctx, uid)
	if err != nil || p.TokenID != nil || p.ReadOnly || (!s.dev && p.NeedsTOTPSetup()) {
		problem.Write(w, r, problem.Forbidden)
		return
	}
	switch {
	case r.Method == "POST" && r.Header.Get("X-FreightFlow-Action") != "personal":
		err = problem.Forbidden
	case r.URL.Path == "/api/me/test-email":
		err = s.sendTest(ctx, p)
	case !p.Has(identity.PermMapView):
		err = problem.Forbidden
	case r.URL.Path == "/api/dispatch-hooks":
		if !p.Has(identity.PermFleetManage) || !p.Has(identity.PermAlertsOwn) {
			err = problem.Forbidden
			break
		}
		err = s.dispatchHooks(w, r, uid)
		if err == nil {
			return
		}
	case r.URL.Path == "/api/studies":
		if !p.Has(identity.PermAnalyticsView) {
			err = problem.Forbidden
			break
		}
		err = s.studies(w, r, uid, p)
		if err == nil {
			return
		}
	case r.Pattern == "POST /api/registry/gates/{id}":
		err = s.gates(w, r, p)
	case r.PathValue("id") != "":
		err = s.watch(w, r, uid)
	case r.URL.Path == "/api/address-check":
		s.checkAddresses(w, r)
		return
	case r.PathValue("section") != "":
		err = s.registry(w, r, p)
		if err == nil {
			return
		}
	case r.Method == "GET":
		var items []material
		items, err = s.list(ctx, uid)
		if err == nil {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(items)
			return
		}
	default:
		var e edit
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536))
		d.DisallowUnknownFields()
		if d.Decode(&e) != nil || d.Decode(new(any)) != io.EOF {
			err = problem.BadRequest
		} else {
			err = s.apply(ctx, uid, e)
		}
	}
	var detail *problem.Problem
	var pg *pgconn.PgError
	switch {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case errors.As(err, &detail):
		problem.Write(w, r, detail)
	case errors.As(err, &pg) && pg.Code == "23505":
		problem.Write(w, r, problem.Conflict)
	default:
		problem.Write(w, r, problem.Internal)
	}
}

func (s *personal) list(ctx context.Context, uid uuid.UUID) ([]material, error) {
	rows, err := s.pool.Query(ctx, `SELECT id,folder,title,kind,href,note,passport,updated FROM core.research_item WHERE owner_id=$1 ORDER BY updated DESC,id`, uid)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[material])
}

func validFolder(v string) bool {
	return v != "" && v != "+" && v == strings.TrimSpace(v) && utf8.RuneCountInString(v) <= 80
}

func validMaterial(m material) bool {
	if !validFolder(m.Folder) || strings.TrimSpace(m.Title) == "" || utf8.RuneCountInString(m.Title) > 200 || utf8.RuneCountInString(m.Note) > 1000 || utf8.RuneCountInString(m.Passport) > 4000 || len(m.Href) > 8192 || strings.ContainsAny(m.Href, "\\\r\n\t#") {
		return false
	}
	u, err := url.ParseRequestURI(m.Href)
	if err != nil || u.IsAbs() || u.Host != "" || u.RawPath != "" {
		return false
	}
	switch m.Kind {
	case "route":
		return u.Path == "/network" && u.Query().Get("trip") != ""
	case "site":
		return u.Path == "/site-selection"
	case "report":
		return u.Path == "/reports" && uuid.Validate(u.Query().Get("report")) == nil
	}
	prefix, ok := map[string]string{"territory": "/territories/", "scenario": "/scenarios/", "facility": "/facilities/"}[m.Kind]
	return ok && strings.HasPrefix(u.Path, prefix) && uuid.Validate(strings.TrimPrefix(u.Path, prefix)) == nil
}

func (s *personal) apply(ctx context.Context, uid uuid.UUID, e edit) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Изменения одной подборки из двух вкладок выполняются последовательно.
	if _, err = tx.Exec(ctx, "SELECT id FROM core.app_user WHERE id=$1 FOR UPDATE", uid); err != nil {
		return err
	}
	var result pgconn.CommandTag
	switch e.Action {
	case "save":
		m := e.Item
		if !validMaterial(m) {
			return problem.BadRequest
		}
		if m.ID == uuid.Nil {
			var n int
			if err = tx.QueryRow(ctx, "SELECT count(*) FROM core.research_item WHERE owner_id=$1", uid).Scan(&n); err != nil {
				return err
			}
			if n >= 500 {
				return problem.New(422, "limit", "Можно сохранить до 500 материалов")
			}
			result, err = tx.Exec(ctx, `INSERT INTO core.research_item(owner_id,folder,title,kind,href,note,passport) VALUES($1,$2,$3,$4,$5,$6,$7)`, uid, m.Folder, m.Title, m.Kind, m.Href, m.Note, m.Passport)
		} else {
			result, err = tx.Exec(ctx, `UPDATE core.research_item SET folder=$3,title=$4,note=$5,updated=now() WHERE owner_id=$1 AND id=$2`, uid, m.ID, m.Folder, m.Title, m.Note)
		}
	case "remove":
		result, err = tx.Exec(ctx, `DELETE FROM core.research_item WHERE owner_id=$1 AND id=$2`, uid, e.ID)
	case "rename":
		if !validFolder(e.Name) || !validFolder(e.Folder) || e.Folder == "Избранное" {
			return problem.BadRequest
		}
		result, err = tx.Exec(ctx, `UPDATE core.research_item SET folder=$3 WHERE owner_id=$1 AND folder=$2 AND NOT EXISTS(SELECT 1 FROM core.research_item WHERE owner_id=$1 AND folder=$3)`, uid, e.Folder, e.Name)
	default:
		return problem.BadRequest
	}
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return problem.Conflict
	}
	return tx.Commit(ctx)
}

func (s *personal) sendTest(ctx context.Context, p identity.Principal) error {
	if !s.configured || s.mailer == nil || p.Email == "" {
		return problem.Unavailable
	}
	result, err := s.pool.Exec(ctx, `INSERT INTO core.mail_check(owner_id) VALUES($1) ON CONFLICT(owner_id) DO UPDATE SET requested=now() WHERE core.mail_check.requested < now()-interval '1 minute'`, p.UserID)
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return problem.TooMany
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err = s.mailer.Send(ctx, mail.Message{To: p.Email, Subject: "FreightFlow · Проверка уведомлений", Text: "Вы запросили проверку доставки в профиле FreightFlow. Это разовое письмо. Ваши настройки уведомлений остались прежними."}); err != nil {
		return problem.Unavailable
	}
	return nil
}
