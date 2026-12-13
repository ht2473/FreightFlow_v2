package ingest

import "testing"

func TestServerSources(t *testing.T) {
	s := Service{}
	if !s.CanSchedule("osm") {
		t.Fatal("unrestricted stand")
	}
	s.d.ServerSources = []string{"basemap", "dtp_moscow"}
	if !s.CanSchedule("basemap") || s.CanSchedule("osm") || s.CanSchedule("mos_bridges") {
		t.Fatal("server source whitelist")
	}
}
