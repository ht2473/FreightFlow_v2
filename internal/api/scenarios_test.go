package api

import (
	"testing"

	"github.com/google/uuid"

	"freightflow/internal/scenario"
)

// Новый объект в базе не существует: времени базы нет, и итог сценария всё равно отдаётся
// (null в baseMin не проходит схему ответа, и падал бы весь список сценариев).
func TestToScenarioNewFacilityWithoutBase(t *testing.T) {
	sm := 12.5
	sc := &scenario.Scenario{
		Status: "done",
		Params: scenario.Params{Profile: "truck_20", Targets: []string{"mkad"}},
		Summary: &scenario.Summary{
			Targets:  []scenario.TargetSummary{},
			Closures: []scenario.ClosureInfo{},
			NewFacility: []scenario.EntityTime{
				{Kind: "mkad", ScenarioMin: &sm, BaseStatus: "unreachable", ScenarioStatus: "ok"},
			},
		},
	}
	out, err := toScenario(sc)
	if err != nil {
		t.Fatal(err)
	}
	nf := out.Summary.Value.NewFacility
	if len(nf) != 1 || nf[0].BaseMin.Set || nf[0].ScenarioMin.Value != sm {
		t.Fatalf("newFacility = %+v", nf)
	}
}

func TestClosureCoverageInAPI(t *testing.T) {
	id := uuid.New()
	sc := &scenario.Scenario{
		Status: "done", Params: scenario.Params{Profile: "truck_12", ClosedFacilityID: &id, Targets: []string{"mkad"}},
		Summary: &scenario.Summary{ClosedFacilityName: "Склад", Coverage: []scenario.IsoSummary{{Origin: "coverage", Name: "Охват", Minutes: 15, BaseKm2: 8.2}}, Targets: []scenario.TargetSummary{}, Closures: []scenario.ClosureInfo{}},
	}
	out, err := toScenario(sc)
	if err != nil {
		t.Fatal(err)
	}
	s := out.Summary.Value
	if out.Params.ClosedFacilityId.Value != id || s.ClosedFacilityName.Value != "Склад" || len(s.Coverage) != 1 || s.Coverage[0].BaseKm2 != 8.2 || s.Coverage[0].ScenarioKm2 != 0 {
		t.Fatalf("объект или зона обслуживания потеряны: %+v", out)
	}
}
