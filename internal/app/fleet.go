package app

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"freightflow/internal/fleet"
	"freightflow/internal/identity"
	"freightflow/internal/platform/problem"
	"freightflow/internal/platform/ratelimit"
	"freightflow/internal/platform/session"
)

func mountFleet(mux *http.ServeMux, pool *pgxpool.Pool, ids *identity.Service, sessions *session.Manager, requireTOTP bool, roads fleet.Roads, changed fleet.ChangeHook) {
	service := fleet.Service{Pool: pool, Audit: ids, Roads: roads, Changed: changed}
	planning := make(chan struct{}, 2)
	limit := ratelimit.New(200*time.Millisecond, 300)
	handler := func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		ctx := r.Context()
		var p identity.Principal
		var err error
		if auth := r.Header.Get("Authorization"); auth != "" {
			scheme, token, ok := strings.Cut(auth, " ")
			if !ok || !strings.EqualFold(scheme, "Bearer") {
				problem.Write(w, r, problem.Unauthorized)
				return
			}
			p, err = ids.AuthenticateAPIToken(ctx, token)
			if err != nil || p.TokenID == nil {
				problem.Write(w, r, problem.Unauthorized)
				return
			}
			if !limit.Allow(p.TokenID.String()) {
				problem.Write(w, r, problem.TooMany)
				return
			}
		} else {
			uid, at, ok := sessions.UserID(ctx)
			if !ok {
				problem.Write(w, r, problem.Unauthorized)
				return
			}
			valid, e := ids.SessionsValidAfter(ctx, uid)
			if e != nil || at.Before(valid.Add(-time.Second)) {
				problem.Write(w, r, problem.Unauthorized)
				return
			}
			p, err = ids.Principal(ctx, uid)
			if err != nil || (requireTOTP && p.NeedsTOTPSetup()) || (r.Method == http.MethodPost && r.Header.Get("X-FreightFlow-Action") != "fleet") {
				problem.Write(w, r, problem.Forbidden)
				return
			}
		}
		space, err := uuid.Parse(r.PathValue("space"))
		if err != nil || space == uuid.Nil {
			problem.Write(w, r, problem.BadRequest)
			return
		}
		var c *fleet.Command
		if r.Method == http.MethodPost {
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10))
			dec.DisallowUnknownFields()
			if dec.Decode(&c) != nil || c == nil || dec.Decode(new(any)) != io.EOF {
				problem.Write(w, r, problem.BadRequest)
				return
			}
			if c.Action == "previewRoadPlan" || c.Action == "roadPlan" {
				select {
				case planning <- struct{}{}:
					defer func() { <-planning }()
				default:
					problem.Write(w, r, problem.TooMany.WithDetail("Идут другие расчёты автопарка. Повторите через минуту."))
					return
				}
			}
		}
		board, err := service.Dispatch(ctx, p, space, r.PathValue("date"), c)
		if err != nil {
			var detail *problem.Problem
			switch {
			case errors.As(err, &detail):
				problem.Write(w, r, detail)
			case errors.Is(err, pgx.ErrNoRows):
				problem.Write(w, r, problem.NotFound)
			default:
				problem.Write(w, r, problem.Internal)
			}
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(board)
	}
	mux.HandleFunc("GET /api/v1/fleet/{space}/{date}", handler)
	mux.HandleFunc("POST /api/v1/fleet/{space}/{date}", handler)
}
