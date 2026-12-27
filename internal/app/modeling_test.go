package app

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"freightflow/internal/platform/httpx"
	"freightflow/internal/routing"
)

func TestFlowNetworkResponse(t *testing.T) {
	for _, tc := range []struct {
		name   string
		cancel bool
		err    error
		status string
	}{
		{"client left", true, context.Canceled, "499"},
		{"client left during encoding", true, nil, "499"},
		{"calculation timed out", false, context.DeadlineExceeded, "503"},
		{"internal cancellation", false, context.Canceled, "503"},
		{"missing graph", false, routing.ErrNoAnalysis, "404"},
		{"ready", false, nil, "200"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			var logs bytes.Buffer
			h := httpx.AccessLog(slog.New(slog.NewTextHandler(&logs, nil)))(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if tc.cancel {
					cancel()
				}
				writeFlowNetwork(w, r, []byte("{}"), tc.err)
			}))
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, httptest.NewRequestWithContext(ctx, http.MethodGet, "/api/modeling/network", nil))
			if !strings.Contains(logs.String(), "status="+tc.status) {
				t.Fatalf("log: %s", logs.String())
			}
			if tc.cancel && (rec.Body.Len() != 0 || !strings.Contains(logs.String(), "level=INFO")) {
				t.Fatalf("unexpected response after cancellation: %s %s", rec.Body.String(), logs.String())
			}
			if !tc.cancel && rec.Body.Len() == 0 {
				t.Fatal("missing response")
			}
		})
	}
}
