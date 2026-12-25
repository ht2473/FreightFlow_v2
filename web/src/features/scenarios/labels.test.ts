import { expect, it } from "vitest";
import { paramsSummary, type Scenario, scenarioPassport } from "./labels";

it("в паспорте переезда остаются даты, условия, цель и охват сети", () => {
  const sc = {
    params: {
      profile: "truck_12",
      zones: false,
      closedFacilityId: "old",
      newFacility: { name: "Склад на юге", lat: 55.5, lon: 37.5 },
      targets: ["mkad"],
    },
    finishedAt: "2026-03-19T13:00:00Z",
    graphBuiltAt: "2026-02-13T13:00:00Z",
    summary: {
      closedFacilityName: "Склад на севере",
      coverage: [{ minutes: 15, baseKm2: 150, scenarioKm2: 120 }],
      targets: [{ kind: "mkad", affected: 0, gained: 0, lost: 0 }],
    },
  } as Scenario;
  expect(paramsSummary(sc.params)).toContain("закрытие объекта");
  const passport = scenarioPassport(sc);
  for (const text of [
    "Склад на севере",
    "Склад на юге",
    "19.03.2026",
    "13.02.2026",
    "МКАД",
    "150 → 120 км²",
    "truck_12",
  ])
    expect(passport).toContain(text);
  expect(passport.length).toBeLessThanOrEqual(4000);
});
