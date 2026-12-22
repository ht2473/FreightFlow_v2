import { expect, it } from "vitest";
import type { Scenario } from "./labels";
import { withProgress } from "./useScenarioEvents";

it("ход расчёта обновляет только активный сценарий с тем же идентификатором", () => {
  const e = { id: "current", kind: "scenario", total: 30, done: 7, stage: "Расчёт" };
  const sc = { id: e.id, status: "queued" } as Scenario;
  expect(withProgress(sc, e)).toMatchObject({ status: "running", progress: { total: 30, done: 7 } });
  expect(withProgress(sc, { ...e, id: "other" })).toBe(sc);
  for (const status of ["done", "cancelled", "failed"] as const) {
    const finished = { ...sc, status };
    expect(withProgress(finished, e)).toBe(finished);
  }
});
