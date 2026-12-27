package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"freightflow/internal/identity"
	"freightflow/internal/platform/cache"
	"freightflow/internal/platform/problem"
	"freightflow/internal/routing"
)

// Одновременно держим в памяти только один расчёт путей, общий для всех сессий.
func (s *personal) flowNetwork() http.HandlerFunc {
	networks := cache.New[[]byte](10*time.Minute, 1)
	slot := make(chan struct{}, 1)
	load := func(ctx context.Context) ([]byte, error) {
		select {
		case slot <- struct{}{}:
			defer func() { <-slot }()
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if data, ok := networks.Get("corridors"); ok {
			return data, nil
		}

		network, err := routing.LoadFlowNetwork(ctx, s.pool)
		if err != nil {
			return nil, err
		}
		if err = ctx.Err(); err != nil {
			return nil, err
		}
		data, err := json.Marshal(network)
		if err == nil {
			networks.Set("corridors", data)
		}
		return data, err
	}
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancel()
		uid, at, ok := s.sessions.UserID(ctx)
		if !ok {
			problem.Write(w, r, problem.Unauthorized)
			return
		}
		valid, err := s.ids.SessionsValidAfter(ctx, uid)
		if errors.Is(r.Context().Err(), context.Canceled) {
			return
		}
		if err != nil || at.Before(valid.Add(-time.Second)) {
			problem.Write(w, r, problem.Unauthorized)
			return
		}
		p, err := s.ids.Principal(ctx, uid)
		if errors.Is(r.Context().Err(), context.Canceled) {
			return
		}
		if err != nil || p.TokenID != nil || p.ReadOnly || (!s.dev && p.NeedsTOTPSetup()) || !p.Has(identity.PermAnalyticsView) || !p.Has(identity.PermRoutingUse) || !p.Has(identity.PermMapView) {
			problem.Write(w, r, problem.Forbidden)
			return
		}
		data, err := load(ctx)
		writeFlowNetwork(w, r, data, err)
	}
}

func writeFlowNetwork(w http.ResponseWriter, r *http.Request, data []byte, err error) {
	// Уход со страницы отменяет запрос. Тайм-аут расчёта при открытом соединении остаётся ошибкой.
	if errors.Is(r.Context().Err(), context.Canceled) {
		return
	}
	if errors.Is(err, routing.ErrNoAnalysis) {
		problem.Write(w, r, problem.NotFound.WithDetail("Для расчёта нужны граф анализа и объекты хотя бы в двух округах."))
		return
	}
	if err != nil {
		problem.Write(w, r, problem.Unavailable.WithDetail("Не удалось подготовить граф. Повторите расчёт позже."))
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(data)
}
