package ingest

import (
	"errors"
	"testing"
)

type testServerSource struct {
	Source
	desc Descriptor
}

func (s testServerSource) Descriptor() Descriptor { return s.desc }

func TestServerSources(t *testing.T) {
	s := Service{sources: map[string]Source{
		"osm": testServerSource{}, "basemap": testServerSource{},
		"mos_bridges": testServerSource{desc: Descriptor{Secrets: []string{"key"}}},
	}}
	if !s.CanSchedule("osm") || s.CanSchedule("unknown") {
		t.Fatal("unrestricted stand")
	}
	s.d.ServerSources = []string{"basemap", "mos_bridges"}
	if !s.CanSchedule("basemap") || s.ServerLoad("osm") != "external" || s.ServerLoad("mos_bridges") != "missingKey" {
		t.Fatal("server source rules")
	}
	for _, code := range []string{"osm", "mos_bridges"} {
		if _, err := s.Enqueue(t.Context(), code, TriggerManual, true, nil); !errors.Is(err, ErrSourceExternal) {
			t.Fatal(code, err)
		}
		if _, err := s.SetEnabled(t.Context(), code, true); !errors.Is(err, ErrSourceExternal) {
			t.Fatal(code, err)
		}
	}
	s.d.Secrets = map[string]string{"key": "configured"}
	if !s.CanSchedule("mos_bridges") {
		t.Fatal("key configured")
	}
	s.d.ServerSources = []string{"basemap"}
	if s.CanSchedule("mos_bridges") {
		t.Fatal("key cannot bypass server settings")
	}
}
