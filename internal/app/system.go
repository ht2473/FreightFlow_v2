package app

import (
	"context"
	"encoding/json"
	"net/http"
	"runtime/metrics"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"freightflow/internal/identity"
	"freightflow/internal/platform/db"
	"freightflow/internal/platform/httpx"
	"freightflow/internal/platform/jobs"
	"freightflow/internal/platform/session"
	"freightflow/internal/routing"
)

type systemPanel struct {
	controls
	pool         *pgxpool.Pool
	ids          *identity.Service
	sessions     *session.Manager
	jobs         *jobs.Client
	routing      *routing.Client
	dev          bool
	start        time.Time
	traffic      httpx.History
	mu           sync.Mutex
	last         probe
	incidents    []incident
	journal      *journal
	days         []daySummary
	journalError bool
}

type probe struct {
	At                        time.Time
	Graph                     int64
	Database, Routing, Worker bool
	Delayed, Waiting          int
	FreeMB                    uint64
	LongestSec                int64
}

type incident struct {
	Component                           string
	Since                               time.Time
	Recovered, Acknowledged, MutedUntil *time.Time
}

type failedJob struct {
	ID   int64
	Kind string
	At   time.Time
}

type systemInfo struct {
	Version                     string
	Start                       time.Time
	Probe                       probe
	Incidents                   []incident
	Used, Capacity              int32
	Heap                        uint64
	Traffic                     httpx.Traffic
	Failed                      []failedJob
	Days                        []daySummary
	HistoryAvailable            bool
	Options                     *workspaceOptions
	MailConfigured, MailEnabled bool
}

func (s *systemPanel) monitor(ctx context.Context) error {
	tick := time.NewTicker(30 * time.Second)
	defer tick.Stop()
	if s.journal != nil {
		defer s.journal.root.Close()
	}
	for {
		s.check(ctx)
		s.traffic.Mark(time.Now())
		s.notify(ctx)
		err := s.persist(time.Now())
		s.mu.Lock()
		s.journalError = err != nil
		s.mu.Unlock()
		select {
		case <-ctx.Done():
			return nil
		case <-tick.C:
		}
	}
}

func (s *systemPanel) check(parent context.Context) {
	ctx, cancel := context.WithTimeout(parent, 2*time.Second)
	defer cancel()
	var p probe
	err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM queue.river_leader WHERE expires_at>now()),
 (SELECT count(*) FROM report.schedule WHERE enabled AND next_run_at<now()-interval '5 minutes'),
 (SELECT count(*) FROM queue.river_job WHERE state IN ('available','retryable')),
 (SELECT coalesce(extract(epoch from now()-min(started_at))::bigint,0) FROM scenario.scenario WHERE status='running')`).Scan(&p.Worker, &p.Delayed, &p.Waiting, &p.LongestSec)
	p.Database = err == nil
	rc, stop := context.WithTimeout(parent, 3*time.Second)
	defer stop()
	st, err := s.routing.Status(rc)
	p.Routing = err == nil
	p.Graph = st.Tileset
	p.At = time.Now()
	if s.journal != nil {
		p.FreeMB = freeSpaceMB(s.journal.root.Name())
	}
	s.store(p)
}

func (s *systemPanel) store(p probe) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p.At.Before(s.last.At) {
		return
	}
	s.last = p
	for _, c := range []struct {
		name string
		ok   bool
	}{{"database", p.Database}, {"routing", p.Routing}, {"worker", p.Worker}, {"reports", p.Delayed == 0}} {
		if !p.Database && (c.name == "worker" || c.name == "reports") {
			continue
		}
		open := false
		for i := range s.incidents {
			item := &s.incidents[i]
			if item.Component == c.name && item.Recovered == nil {
				open = true
				if c.ok {
					item.Recovered = &p.At
					if item.MutedUntil == nil || p.At.After(*item.MutedUntil) {
						s.enqueueNotice(*item)
					}
				}
			}
		}
		if !c.ok && !open {
			s.incidents = append([]incident{{Component: c.name, Since: p.At}}, s.incidents...)
			s.enqueueNotice(s.incidents[0])
		}
	}
	for len(s.incidents) > 100 {
		for i := len(s.incidents) - 1; i >= 0; i-- {
			if s.incidents[i].Recovered != nil {
				s.incidents = append(s.incidents[:i], s.incidents[i+1:]...)
				break
			}
		}
	}
}

func panelAccess(p identity.Principal, dev, command bool) bool {
	return p.TokenID == nil && !p.ReadOnly && p.Has(identity.PermAuditView) && (dev || !p.NeedsTOTPSetup()) && (!command || p.Has(identity.PermSettingsManage))
}

func (s *systemPanel) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	ctx := r.Context()
	uid, at, ok := s.sessions.UserID(ctx)
	if !ok {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	valid, err := s.ids.SessionsValidAfter(ctx, uid)
	if err != nil || at.Before(valid.Add(-time.Second)) {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	actor, err := s.ids.Principal(ctx, uid)
	if err == nil && r.URL.Path == "/api/system/notice" && actor.TokenID == nil && !actor.ReadOnly && (s.dev || !actor.NeedsTOTPSetup()) {
		s.notice(w, r, actor)
		return
	}
	command := r.Method == http.MethodPost
	if err != nil || !panelAccess(actor, s.dev, command) {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if command {
		if r.Header.Get("X-FreightFlow-Action") != "system" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		var input panelCommand
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&input) != nil || strings.TrimSpace(input.Reason) == "" || len(input.Reason) > 500 {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		input.Reason = strings.TrimSpace(input.Reason)
		if !s.confirm(w, r, actor, input) {
			return
		}
		if !s.execute(ctx, actor, input) {
			w.WriteHeader(http.StatusConflict)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.URL.Query().Has("sessions") {
		s.listSessions(w, r, actor)
		return
	}
	n, _ := strconv.Atoi(r.URL.Query().Get("minutes"))
	switch n {
	case 15, 60, 1440, 10080:
	default:
		n = 15
	}
	stat := s.pool.Stat()
	mem := []metrics.Sample{{Name: "/memory/classes/heap/objects:bytes"}}
	metrics.Read(mem)
	info := systemInfo{Version: Version, Start: s.start, Used: stat.AcquiredConns(), Capacity: stat.MaxConns(), Heap: mem[0].Value.Uint64(), Traffic: s.traffic.Window(time.Now(), n)}
	s.mu.Lock()
	info.Probe = s.last
	info.Days = append([]daySummary(nil), s.days...)
	info.HistoryAvailable = s.journal != nil && !s.journalError
	info.Incidents = append([]incident(nil), s.incidents...)
	s.mu.Unlock()
	rows, err := s.pool.Query(ctx, `SELECT id,kind,finalized_at FROM queue.river_job WHERE state='discarded' AND finalized_at>=now()-interval '24 hours' ORDER BY finalized_at DESC LIMIT 25`)
	if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	info.Failed, err = pgx.CollectRows(rows, pgx.RowToStructByPos[failedJob])
	if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	if actor.Has(identity.PermSettingsManage) {
		s.readOptions(ctx, actor, &info)
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(info)
}

func (s *systemPanel) command(ctx context.Context, p identity.Principal, action, id, reason string) bool {
	entry := identity.AuditEntry{Action: "system." + action, EntityType: "system", EntityID: id, Details: map[string]any{"reason": reason}}
	switch action {
	case "check":
		entry.EntityID = "dependencies"
		s.check(ctx)
		s.mu.Lock()
		result := s.last
		s.mu.Unlock()
		entry.Details["result"] = result
		return s.ids.Audit(ctx, &p, entry, identity.RequestMeta{}) == nil
	case "retry":
		jobID, err := strconv.ParseInt(id, 10, 64)
		if err != nil || !p.Has(identity.PermDataManage) {
			return false
		}
		// Только идемпотентное восстановление индекса. Повтор отправок и загрузок исключён.
		err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
			var kind string
			if e := tx.QueryRow(ctx, `SELECT kind FROM queue.river_job WHERE id=$1 AND kind='search.reindex' AND state='discarded' AND finalized_at>=now()-interval '24 hours' AND NOT EXISTS(SELECT 1 FROM queue.river_job WHERE kind='search.reindex' AND state IN ('available','running','retryable')) FOR UPDATE`, jobID).Scan(&kind); e != nil {
				return e
			}
			if _, e := s.jobs.JobRetryTx(ctx, tx, jobID); e != nil {
				return e
			}
			entry.Details["kind"] = kind
			return s.ids.AuditTx(ctx, tx, &p, entry)
		})
		return err == nil
	case "ack", "mute":
		s.mu.Lock()
		defer s.mu.Unlock()
		now := time.Now()
		for i := range s.incidents {
			item := &s.incidents[i]
			if item.Recovered != nil || item.Component+"_"+item.Since.Format(time.RFC3339Nano) != id {
				continue
			}
			if action == "ack" && item.Acknowledged != nil || action == "mute" && item.MutedUntil != nil && item.MutedUntil.After(now) {
				return false
			}
			entry.Details["component"] = item.Component
			if s.ids.Audit(ctx, &p, entry, identity.RequestMeta{}) != nil {
				return false
			}
			if action == "ack" {
				item.Acknowledged = &now
			} else {
				until := now.Add(time.Hour)
				item.MutedUntil = &until
			}
			return true
		}
	}
	return false
}
