package workspaces

import (
	"net/url"
	"strconv"
	"strings"
	"time"
)

func validAtlas(query string) bool {
	q, err := url.ParseQuery(query)
	if err != nil {
		return false
	}
	for key, values := range q {
		if len(values) != 1 {
			return false
		}
		switch key {
		case "c", "z", "bearing", "pitch", "mode", "day", "compare", "other", "zone":
		default:
			return false
		}
	}
	panel := func(mode, day string) bool {
		switch mode {
		case "points", "heat", "buildings", "area", "confidence":
			_, err := time.Parse(time.DateOnly, day)
			return err == nil
		default:
			return false
		}
	}
	if !panel(q.Get("mode"), q.Get("day")) || (q.Has("compare") || q.Has("other")) && !panel(q.Get("compare"), q.Get("other")) {
		return false
	}
	inRange := func(key string, min, max float64) bool {
		value, err := strconv.ParseFloat(q.Get(key), 64)
		return err == nil && value >= min && value <= max
	}
	if !inRange("z", 8, 18) || !inRange("pitch", 0, 60) || !inRange("bearing", -180, 180) {
		return false
	}
	point := func(value string) (float64, float64, bool) {
		x, y, _ := strings.Cut(value, ",")
		lon, errX := strconv.ParseFloat(x, 64)
		lat, errY := strconv.ParseFloat(y, 64)
		return lon, lat, errX == nil && errY == nil && lon >= 36.3 && lon <= 39 && lat >= 54.9 && lat <= 56.55
	}
	if _, _, ok := point(q.Get("c")); !ok {
		return false
	}
	if !q.Has("zone") {
		return true
	}
	sw, ne, _ := strings.Cut(q.Get("zone"), ":")
	w, s, ok1 := point(sw)
	e, n, ok2 := point(ne)
	return ok1 && ok2 && w < e && s < n
}
