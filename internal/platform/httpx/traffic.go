package httpx

import (
	"strings"
	"time"
)

// В историю попадают только названия разделов из закрытого справочника.
func Module(path string) string {
	if strings.HasPrefix(path, "/map/") || strings.HasPrefix(path, "/tiles/") {
		return "Карта"
	}
	part, api := strings.CutPrefix(path, "/api/v1/")
	if !api {
		return "Интерфейс"
	}
	first, _, _ := strings.Cut(part, "/")
	switch first {
	case "routing", "network":
		return "Транспортная сеть"
	case "scenarios", "site-selection":
		return "Сценарии и локации"
	case "facilities", "territories":
		return "Объекты и территории"
	case "reports", "report-templates", "exports", "schedules":
		return "Отчёты и экспорт"
	case "alerts", "alert-rules", "notifications", "operations":
		return "Мониторинг"
	case "metrics", "indexes", "analytics", "dashboard":
		return "Аналитика"
	case "admin", "data":
		return "Управление"
	default:
		return "Другие запросы API"
	}
}

// Mark различает пустую минуту наблюдения и перерыв в сборе.
func (h *History) Mark(now time.Time) {
	m := now.Unix() / 60
	h.mu.Lock()
	defer h.mu.Unlock()
	b := &h.minutes[m%historyMinutes]
	if b.Minute < m {
		*b = distribution{Minute: m}
	}
}

type Sample struct {
	Minute  int64
	Version string
	Groups  map[string]Counters
}
type Counters struct {
	Count, Client, Server int
	Bins                  [len(limits) + 1]int
}

func (h *History) SampleAt(now time.Time, version string) Sample {
	h.mu.Lock()
	defer h.mu.Unlock()
	m := now.Unix() / 60
	out := Sample{Minute: m, Version: version, Groups: make(map[string]Counters)}
	d := h.minutes[m%historyMinutes]
	if d.Minute == m {
		for k, v := range d.groups {
			out.Groups[k] = *v
		}
	}
	return out
}

func (h *History) Restore(snapshot Sample, now time.Time) {
	if snapshot.Minute <= 0 || snapshot.Minute > now.Unix()/60 || snapshot.Minute <= now.Unix()/60-historyMinutes {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	b := &h.minutes[snapshot.Minute%historyMinutes]
	if b.Minute >= snapshot.Minute {
		return
	}
	*b = distribution{Minute: snapshot.Minute, groups: make(map[string]*Counters)}
	for k, v := range snapshot.Groups {
		b.groups[k] = &v
		b.Count += v.Count
		b.Client += v.Client
		b.Server += v.Server
		for j, n := range v.Bins {
			b.bins[j] += n
		}
	}
}

type ModuleStats struct {
	Name                            string
	Count, Client, Server, P50, P95 int
}
