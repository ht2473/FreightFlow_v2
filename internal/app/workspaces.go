package app

import (
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"freightflow/internal/identity"
	"freightflow/internal/platform/problem"
	"freightflow/internal/platform/session"
	"freightflow/internal/report"
	"freightflow/internal/workspaces"
)

type workspaceHandler struct {
	service     *workspaces.Service
	reports     *report.Service
	ids         *identity.Service
	sessions    *session.Manager
	requireTOTP bool
}

func mountWorkspaces(mux *http.ServeMux, pool *pgxpool.Pool, ids *identity.Service, sessions *session.Manager, requireTOTP bool, reports *report.Service) {
	h := &workspaceHandler{workspaces.New(pool, ids), reports, ids, sessions, requireTOTP}
	mux.Handle("GET /api/workspaces/{$}", h)
	mux.Handle("GET /api/workspaces/agenda", h)
	mux.Handle("GET /api/workspaces/inbox", h)
	mux.Handle("GET /api/workspaces/{space}/projects/{id}/files/{card}", h)
	mux.Handle("GET /api/workspaces/{space}", h)
	mux.Handle("GET /api/workspaces/{space}/facilities/{id}", h)
	mux.Handle("GET /api/workspaces/{space}/projects/{id}", h)
	mux.Handle("GET /api/workspaces/{space}/reports/{id}", h)
	mux.Handle("POST /api/workspaces/{$}", h)
	mux.Handle("POST /api/workspaces/{space}/{action}", h)
	mux.Handle("POST /api/workspaces/{space}/{action}/{id}", h)
}

func (h *workspaceHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	ctx := r.Context()
	uid, at, ok := h.sessions.UserID(ctx)
	if !ok {
		problem.Write(w, r, problem.Unauthorized)
		return
	}
	valid, err := h.ids.SessionsValidAfter(ctx, uid)
	if err != nil || at.Before(valid.Add(-time.Second)) {
		problem.Write(w, r, problem.Unauthorized)
		return
	}
	p, err := h.ids.Principal(ctx, uid)
	if err != nil || p.TokenID != nil || p.ReadOnly || (h.requireTOTP && p.NeedsTOTPSetup()) || !p.Has(identity.PermMapView) {
		problem.Write(w, r, problem.Forbidden)
		return
	}
	out, err := h.handle(w, r, p)
	if err != nil {
		var detail *problem.Problem
		switch {
		case errors.As(err, &detail):
			problem.Write(w, r, detail)
		case errors.Is(err, pgx.ErrNoRows), errors.Is(err, report.ErrNotFound), errors.Is(err, report.ErrNotReady):
			problem.Write(w, r, problem.NotFound)
		default:
			problem.Write(w, r, problem.Internal)
		}
		return
	}
	if out != nil {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(out)
	}
}

func (h *workspaceHandler) handle(w http.ResponseWriter, r *http.Request, p identity.Principal) (any, error) {
	ctx := r.Context()
	var space, target uuid.UUID
	var err error
	if raw := r.PathValue("space"); raw != "" {
		if space, err = uuid.Parse(raw); err != nil || space == uuid.Nil {
			return nil, problem.BadRequest
		}
	}
	if raw := r.PathValue("id"); raw != "" {
		if target, err = uuid.Parse(raw); err != nil || target == uuid.Nil {
			return nil, problem.BadRequest
		}
	}
	if r.Method == http.MethodPost {
		if r.Header.Get("X-FreightFlow-Action") != "workspace" {
			return nil, problem.Forbidden
		}
		c := &workspaces.Command{Space: space, Target: target, Action: r.PathValue("action")}
		var limit int64 = 16384
		switch c.Action {
		case "":
			c.Action = "create"
		case "create_project", "rename", "rename_org", "delete", "add_member":
			if target != uuid.Nil {
				return nil, problem.BadRequest
			}
		case "message":
			if target == uuid.Nil {
				return nil, problem.BadRequest
			}
			limit = 1450000
		case "project", "change_role", "remove_member", "share_report", "share_scenario", "unpublish", "comment", "edit_comment", "delete_comment":
			if target == uuid.Nil {
				return nil, problem.BadRequest
			}
		default:
			return nil, problem.BadRequest
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
		dec.DisallowUnknownFields()
		if dec.Decode(&c) != nil || c == nil || dec.Decode(new(any)) != io.EOF {
			return nil, problem.BadRequest
		}
		if c.Action == "message" {
			if c.Project.Op != "create" || c.Project.Card.Kind != "message" {
				return nil, problem.BadRequest
			}
			c.Action = "project"
		}
		id, err := h.service.Apply(ctx, p, *c)
		return map[string]uuid.UUID{"space": id}, err
	}
	switch r.Pattern {
	case "GET /api/workspaces/agenda":
		return h.service.Agenda(ctx, p)
	case "GET /api/workspaces/inbox":
		return h.service.Inbox(ctx, p)
	case "GET /api/workspaces/{space}/projects/{id}/files/{card}":
		card, e := uuid.Parse(r.PathValue("card"))
		if e != nil || card == uuid.Nil {
			return nil, problem.BadRequest
		}
		f, e := h.service.Attachment(ctx, p, space, target, card)
		if e != nil {
			return nil, e
		}
		if e = h.ids.Audit(ctx, &p, identity.AuditEntry{Action: "workspace.attachment", EntityType: "workspace", EntityID: space.String(), Details: map[string]any{"projectId": target, "messageId": card}}, identity.RequestMeta{}); e != nil {
			return nil, e
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": f.Name}))
		w.Header().Set("Content-Length", strconv.Itoa(len(f.Data)))
		_, _ = w.Write(f.Data)
		return nil, nil
	case "GET /api/workspaces/{$}":
		return h.service.List(ctx, p.UserID)
	case "GET /api/workspaces/{space}":
		return h.service.Details(ctx, p, space)
	case "GET /api/workspaces/{space}/facilities/{id}":
		var before *uuid.UUID
		if raw := r.URL.Query().Get("before"); raw != "" {
			v, e := uuid.Parse(raw)
			if e != nil {
				return nil, problem.BadRequest
			}
			before = &v
		}
		return h.service.Discussion(ctx, p, space, target, before)
	case "GET /api/workspaces/{space}/projects/{id}":
		var card uuid.UUID
		if id := r.URL.Query().Get("card"); id != "" {
			if card, err = uuid.Parse(id); err != nil || card == uuid.Nil {
				return nil, problem.BadRequest
			}
		}
		if raw := r.URL.Query().Get("since"); raw != "" {
			sequence, err := strconv.Atoi(raw)
			if err != nil || sequence < 0 || card != uuid.Nil {
				return nil, problem.BadRequest
			}
			return h.service.BoardSince(ctx, p, space, target, sequence)
		}
		return h.service.Board(ctx, p, space, target, card)
	case "GET /api/workspaces/{space}/reports/{id}":
		author, id, err := h.service.ReportAccess(ctx, p, space, target)
		if err != nil {
			return nil, err
		}
		f, name, mediaType, size, err := h.reports.ReportFile(ctx, author, id)
		if err != nil {
			return nil, err
		}
		defer f.Close()
		err = h.ids.Audit(ctx, &p, identity.AuditEntry{Action: "workspace.download", EntityType: "workspace", EntityID: space.String(), Details: map[string]any{"reportId": id}}, identity.RequestMeta{})
		if err != nil {
			return nil, err
		}
		w.Header().Set("Content-Type", mediaType)
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
		w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
		_, _ = io.Copy(w, f)
		return nil, nil
	default:
		return nil, problem.NotFound
	}
}
