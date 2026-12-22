package httpx

import (
	"sync"
	"time"
)

// Минутные интервалы ограничивают память независимо от потока запросов.
const historyMinutes = 7 * 24 * 60

var limits = [...]int{1, 2, 5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 30000, 60000}

type distribution struct {
	Minute                int64
	Count, Client, Server int
	bins                  [len(limits) + 1]int
}

type History struct {
	mu      sync.Mutex
	minutes [historyMinutes]distribution
}

func (h *History) record(now time.Time, status int, elapsed time.Duration) {
	m := now.Unix() / 60
	h.mu.Lock()
	defer h.mu.Unlock()
	b := &h.minutes[m%historyMinutes]
	if b.Minute != m {
		*b = distribution{Minute: m}
	}
	b.Count++
	if status >= 500 {
		b.Server++
	} else if status >= 400 {
		b.Client++
	}
	i := 0
	for i < len(limits) && elapsed > time.Duration(limits[i])*time.Millisecond {
		i++
	}
	b.bins[i]++
}

// percentile возвращает верхнюю границу корзины, -1 означает больше минуты.
func (d distribution) percentile(p int) int {
	if d.Count == 0 {
		return 0
	}
	n := (d.Count*p + 99) / 100
	for i, v := range d.bins {
		n -= v
		if n <= 0 && i < len(limits) {
			return limits[i]
		}
	}
	return -1
}

type Traffic struct {
	Count, Client, Server, P50, P95 int
	Series                          []int
}

func (h *History) Window(now time.Time, n int) Traffic {
	n = min(historyMinutes, max(n, 1))
	var buckets [60]int
	out := Traffic{Series: buckets[:min(n, len(buckets))]}
	start := now.Unix()/60 - int64(n) + 1
	var total distribution
	h.mu.Lock()
	defer h.mu.Unlock()
	for j := range n {
		m := start + int64(j)
		d := h.minutes[m%historyMinutes]
		if d.Minute != m {
			continue
		}
		out.Series[j*len(out.Series)/n] += d.Count
		out.Count += d.Count
		out.Client += d.Client
		out.Server += d.Server
		for k, v := range d.bins {
			total.bins[k] += v
		}
	}
	total.Count = out.Count
	out.P50 = total.percentile(50)
	out.P95 = total.percentile(95)
	return out
}
