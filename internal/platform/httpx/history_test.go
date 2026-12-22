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

func TestModuleSnapshot(t *testing.T) {
	now := time.Unix(1800000000, 0)
	h := new(History)
	h.record(now, 404, 21*time.Millisecond, Module("/api/v1/facilities/212"))
	h.record(now, 200, 5*time.Millisecond, Module("/api/v1/facilities/556"))
	h.record(now, 503, time.Second, Module("/api/v1/unknown/secret"))
	next := new(History)
	for range 2 {
		next.Restore(h.SampleAt(now, "test"), now)
	}
	w := next.Window(now, 15)
	if w.Count != 3 || w.Client != 1 || w.Server != 1 || w.P50 != 30 || len(w.Modules) != 2 || w.Modules[0].P95 != 30 || w.Modules[1].Name != "Другие запросы API" {
		t.Fatal(w)
	}
}

func TestEmptyObservation(t *testing.T) {
	now := time.Unix(1800000000, 0)
	h := new(History)
	h.Mark(now)
	h.Mark(now)
	w := h.Window(now, 15)
	if w.Count != 0 || w.Coverage[14] != 1 || w.Coverage[13] != 0 {
		t.Fatal(w)
	}
}
