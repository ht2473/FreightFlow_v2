package app

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"freightflow/internal/platform/httpx"
)

type daySummary struct {
	Day                                 string
	Count, Errors, Minutes, PeakWaiting int
	FreeMB                              uint64
	Version                             string
}
type record struct {
	Traffic httpx.Sample
	Waiting int
	FreeMB  uint64
}
type journal struct {
	root *os.Root
	day  int64
	last int64
}

func (s *systemPanel) history(dir string) *journal {
	path := filepath.Join(dir, "work", "system")
	if os.MkdirAll(path, 0o700) != nil {
		return nil
	}
	root, err := os.OpenRoot(path)
	if err != nil {
		return nil
	}
	j := &journal{root: root, day: -1, last: -1}
	now := time.Now().UTC()
	for delta := 30; delta >= 0; delta-- {
		dt := now.AddDate(0, 0, -delta)
		if delta >= 8 {
			var summary daySummary
			f, e := root.Open(fmt.Sprintf("summary-%d.json", dt.Unix()/86400%31))
			if e == nil {
				if json.NewDecoder(io.LimitReader(f, 4096)).Decode(&summary) == nil && summary.Day == dt.Format(time.DateOnly) {
					s.days = append(s.days, summary)
				}
				_ = f.Close()
			}
			continue
		}
		f, e := root.Open(fmt.Sprintf("minutes-%d.jsonl", dt.Unix()/86400%8))
		if e != nil {
			continue
		}
		scan := bufio.NewScanner(io.LimitReader(f, 8<<20))
		for scan.Scan() {
			var r record
			if json.Unmarshal(scan.Bytes(), &r) != nil || r.Traffic.Minute/1440 != dt.Unix()/86400 || r.Traffic.Minute <= j.last || r.Traffic.Minute >= now.Unix()/60 {
				continue
			}
			j.last = r.Traffic.Minute
			j.day = j.last / 1440
			s.traffic.Restore(r.Traffic, now)
			s.aggregate(r)
		}
		_ = f.Close()
	}
	if f, err := root.Open("incidents.json"); err == nil {
		defer f.Close()
		var items []incident
		if json.NewDecoder(io.LimitReader(f, 65536)).Decode(&items) == nil && len(items) <= 100 {
			s.incidents = items
		}
	}
	return j
}

// Сохраняются только завершённые минуты. Неполные интервалы после перезапуска остаются пропусками.
func (s *systemPanel) persist(now time.Time) error {
	j := s.journal
	if j == nil {
		return fmt.Errorf("нет каталога статистики")
	}
	closed := now.Add(-time.Minute).UTC()
	if closed.Unix()/60 <= j.last || closed.Unix()/60 < s.start.Unix()/60 {
		return nil
	}
	sample := s.traffic.SampleAt(closed, Version)
	s.mu.Lock()
	item := record{Traffic: sample, Waiting: s.last.Waiting, FreeMB: s.last.FreeMB}
	incidents := append([]incident(nil), s.incidents...)
	s.mu.Unlock()
	line, err := json.Marshal(item)
	if err != nil {
		return err
	}
	day := closed.Unix() / 86400
	mode := os.O_CREATE | os.O_WRONLY | os.O_APPEND
	if j.day != day {
		mode |= os.O_TRUNC
	}
	f, err := j.root.OpenFile(fmt.Sprintf("minutes-%d.jsonl", day%8), mode, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(append(line, '\n'))
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	j.day = day
	j.last = sample.Minute
	s.mu.Lock()
	s.aggregate(item)
	summary := s.days[len(s.days)-1]
	s.mu.Unlock()
	payload, err := json.Marshal(summary)
	if err != nil {
		return err
	}
	if err = j.write(fmt.Sprintf("summary-%d.json", day%31), payload); err != nil {
		return err
	}
	state, err := json.Marshal(incidents)
	if err != nil {
		return err
	}
	return j.write("incidents.json", state)
}

func (j *journal) write(name string, data []byte) error {
	if err := j.root.WriteFile(name+".new", data, 0o600); err != nil {
		return err
	}
	return j.root.Rename(name+".new", name)
}

func (s *systemPanel) aggregate(item record) {
	t := item.Traffic
	day := time.Unix(t.Minute*60, 0).UTC().Format(time.DateOnly)
	if len(s.days) == 0 || s.days[len(s.days)-1].Day != day {
		s.days = append(s.days, daySummary{Day: day})
	}
	if len(s.days) > 31 {
		s.days = s.days[len(s.days)-31:]
	}
	d := &s.days[len(s.days)-1]
	d.Minutes++
	d.PeakWaiting = max(d.PeakWaiting, item.Waiting)
	d.FreeMB = item.FreeMB
	if d.Version == "" {
		d.Version = t.Version
	} else if d.Version != t.Version {
		d.Version = "несколько сборок"
	}
	for _, c := range t.Groups {
		d.Count += c.Count
		d.Errors += c.Server
	}
}
