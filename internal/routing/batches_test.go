package routing

import (
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestMatrixBatchReuse(t *testing.T) {
	var calls atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		_, _ = io.WriteString(w, `{"sources_to_targets":[[{"time":120,"distance":1.5}]]}`)
	}))
	defer srv.Close()
	svc := NewService(nil, NewClient(srv.URL))
	in := NearestInput{Sources: []Point{{Lon: 37.5, Lat: 55.7}}, Targets: []Point{{Lon: 37.6, Lat: 55.8}}, GraphBuiltAt: time.Now()}
	run := func(want int64) {
		m, k, err := svc.Nearest(t.Context(), in)
		if err != nil || m[0] != 2 || k[0] != 1.5 || calls.Load() != want {
			t.Fatalf("calls=%d %v %v %v", calls.Load(), m, k, err)
		}
		m[0] = 0
	}
	run(1)
	run(1)
	in.GraphBuiltAt = in.GraphBuiltAt.Add(time.Second)
	run(2)
	in.Exclude.Locations = []ExcludePoint{{Point: in.Sources[0], Heading: 15}}
	run(3)
	in.Exclude.Locations[0].Heading = 45
	run(4)
	in.Profile.GrossT = 12
	run(5)
	in.Sources[0].Lat += 0.1
	run(6)
}
