package routing

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestTruckVariantsKeepLimitsAndDropDuplicate(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Options    map[string]Truck `json:"costing_options"`
			Locations  []Point          `json:"locations"`
			DateTime   map[string]any   `json:"date_time"`
			Exclude    []Ring           `json:"exclude_polygons"`
			Alternates int              `json:"alternates"`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			t.Error(err)
		}
		truck := in.Options["truck"]
		if len(in.Exclude) != 1 || len(in.Locations) != 3 || in.Alternates != 0 || truck.Height != 4 || !truck.Hazmat || truck.Weight != 20 || in.DateTime["value"] != "2026-10-14T10:00" {
			t.Errorf("changed constraints: %+v", in)
		}
		shape := "_p~iF~ps|U_ulLnnqC"
		if truck.Shortest {
			shape += "_mqNvxq`@"
		}
		_, _ = fmt.Fprintf(w, `{"trip":{"legs":[{"shape":"%s"},{"shape":"_p~iF~ps|U_ulLnnqC"}]}}`, shape)
	}))
	defer srv.Close()
	input := RouteRequest{Locations: []Point{pointA, pointB, pointC}, Costing: "truck", Truck: &Truck{Weight: 20, Height: 4, Hazmat: true}, Exclude: []Ring{{{37, 55}, {37, 56}, {38, 55}, {37, 55}}}, Alternates: 2, Depart: time.Date(2026, 10, 14, 7, 0, 0, 0, time.UTC)}
	variants, err := NewClient(srv.URL).truckRoutes(t.Context(), input)
	if err != nil || len(variants) != 2 || len(variants[1].Legs[0].Shape) != 3 {
		t.Fatalf("routes %+v: %v", variants, err)
	}
	if input.Truck.Shortest || input.Truck.UseHighways != nil {
		t.Fatal("request was mutated")
	}
}
