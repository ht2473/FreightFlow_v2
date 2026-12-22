package httpx

import (
	"testing"
	"time"
)

func TestTrafficWindow(t *testing.T) {
	h := new(History)
	now := time.Unix(1800000000, 0)
	h.record(now.Add(-15*time.Minute), 500, time.Minute)
	h.record(now, 404, 21*time.Millisecond)
	h.record(now, 503, time.Minute+time.Millisecond)
	w := h.Window(now, 15)
	if w.Count != 2 || w.Server != 1 || w.Client != 1 || w.P50 != 30 || w.P95 != -1 || w.Series[14] != 2 {
		t.Fatal(w)
	}
	if h.Window(now.Add(7*24*time.Hour), historyMinutes).Count != 0 {
		t.Fatal("expired sample")
	}
}
