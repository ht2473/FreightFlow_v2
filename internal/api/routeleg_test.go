package api

import (
	"testing"

	"freightflow/internal/routing"
)

func TestRouteLegsAndTolls(t *testing.T) {
	paid := true
	line := toRouteLine(routing.Route{CrossedZones: []string{"ttk"}, HasToll: &paid, Legs: []routing.Leg{{Time: 5.25}, {Time: 10}}})
	if len(line.CrossedZones) != 1 || line.CrossedZones[0] != "ttk" || !line.HasToll.Set || !line.HasToll.Value || len(line.LegTimesS) != 2 || line.LegTimesS[0] != 5.25 || line.LegTimesS[1] != 10 {
		t.Fatalf("route details: %+v", line)
	}
	if toRouteLine(routing.Route{}).HasToll.Set {
		t.Fatal("missing toll data must not imply free roads")
	}
}
