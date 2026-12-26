import { describe, expect, it } from "vitest";
import type { Observation } from "@/shared/registry";
import { anomalies, forecast, quarterLabel, quarters, warehousePlan } from "./forecast";
import { locate, warehouseCandidates } from "./network";

const history = (v: number[]) => v.map((value, i) => ({ year: 2019 + i, value }));

describe("Выбор прогноза", () => {
  it("рассчитывает тренд на предыстории", () => {
    const result = forecast(history([100, 110, 120, 130, 140]), 2);
    expect(result).toMatchObject({ model: "trend", target: 2025, estimate: 160, trendMAE: 0, baselineMAE: 10 });
    expect(result?.validation).toHaveLength(2);
    expect(forecast(history([100, 110, 120, 500]), 1)?.validation[0]?.trend).toBe(130);
  });
  it("при равной ошибке оставляет прежнее значение", () => {
    expect(forecast(history([3, 3, 3, 3]), 3)?.model).toBe("baseline");
    expect(forecast(history([10, 8, 6, 4]), 5)?.estimate).toBe(0);
  });
  it("не склеивает интервалы с пропущенными годами", () => {
    expect(forecast([...history([1, 2, 3, 4]), { year: 2024, value: 7 }], 2)).toBeUndefined();
    expect(forecast(history([1, 2, 3]), 1)).toBeUndefined();
  });
  it("проверяет полноту площадей и взвешивает ориентир по населению", () => {
    const row = {
      id: "a",
      name: "A",
      kind: "district" as const,
      areaKm2: 1,
      facilities: 1,
      buildingAreaM2: 5,
      poi: 0,
      worksActive: 1,
      warehouses: 1,
      estimatedWarehouses: 1,
      warehouseFloorM2: 100,
      populationYear: 2022,
      population: 1000,
      residentsByYear: history([700, 800, 900, 1000]),
    };
    const b = {
      ...row,
      id: "b",
      population: 3000,
      residentsByYear: history([3000, 3000, 3000, 3000]),
      warehouses: 0,
      estimatedWarehouses: 0,
    };
    const c = { ...row, id: "c", estimatedWarehouses: 0 };
    const calc = warehousePlan([row, b, c], 1);
    expect(calc.average).toBe(25);
    expect(warehousePlan([row], 2, 100, 10).plan[0]?.fc.estimate).toBeCloseTo(1210);
    expect(calc.plan[0]?.gap).toBe(75);
    expect(calc.plan[2]?.gap).toBeUndefined();
    expect(warehousePlan([row], 1, 100).plan[0]?.gap).toBe(10);
  });
  it("исключает неполные и незавершённые кварталы", () => {
    const rows = ["01", "02", "03", "04", "06"].map((month) => ({
      period: `2024-${month}-01`,
      inputs: { logistics: 2 },
    }));
    expect(quarters(rows, "2024-03-15")).toHaveLength(0);
    const completed = quarters(rows, "2024-07-01");
    expect(completed).toHaveLength(1);
    expect(completed[0]?.value).toBe(6);
    expect(quarterLabel(completed[0]?.year ?? 0)).toBe("2024 · 1 кв.");
  });
  it("не включает заполненные точки в проверку отклонений", () => {
    const values = [10, 10, 10, 10, 10, 10, 15, 20].map((value, i) => ({ period: String(i), value, filled: i === 6 }));
    expect(anomalies(values, 1).rows).toEqual([{ period: "7", value: 20, typical: 10, delta: 10 }]);
  });
});

describe("Сеть доставки", () => {
  const matrix = [
    [{ timeS: 60 }, { timeS: 800 }, {}],
    [{ timeS: 200 }, { timeS: 180 }, { timeS: 480 }],
    [{ timeS: 220 }, { timeS: 140 }, { timeS: 200 }],
  ];
  it("выбирает покрытие перед суммой времени и проверяет резерв", () => {
    expect(locate(matrix, 1, 3, 3)?.best.chosen).toEqual([2]);
    const answer = locate(matrix, 2, 3, 3);
    expect(answer?.results).toHaveLength(3);
    expect(answer?.best.chosen).toEqual([0, 2]);
    expect(answer?.best.mean).toBeCloseTo(400 / 3);
    expect(answer?.outages[1]).toMatchObject({ lost: 1, covered: 2, delay: 660 });
  });
  it("при недоступной сети не выдаёт рекомендаций", () => {
    expect(locate([[{}]], 1, 1, 60)).toBeUndefined();
    expect(locate(matrix, 5, 3, 20)).toBeUndefined();
  });
  it("не выбирает две площадки из одного района", () => {
    const row: Observation = {
      id: "1",
      name: "Склад",
      district: "1",
      type: "warehouse",
      address: null,
      source: "osm",
      lat: 55.7,
      lon: 37.5,
      area: 15,
      levels: 1,
      floors: 15,
      status: "active",
      confidence: 1,
    };
    expect(
      warehouseCandidates([row, { ...row, lon: 37.6, floors: 20 }, { ...row, type: "shop", district: "2" }]),
    ).toEqual([{ name: "Склад", lat: 55.7, lon: 37.6 }]);
  });
});

describe("Проверка на выбранном горизонте", () => {
  it("выбирает метод без знания будущего и сравнивает с фактом через нужное число периодов", () => {
    const fc = forecast(history([100, 110, 120, 130, 0, 20]), 2);
    expect(fc?.reliability.checks).toEqual([
      { origin: 2022, period: 2024, useTrend: true, estimate: 150, actual: 20, error: 130, baseline: 130 },
    ]);
    expect(fc?.reliability).toMatchObject({ mae: 130, baselineMAE: 110, wape: 650, range: undefined });
    expect(forecast(history([10, 20, 30, 40, 50]), 2)?.reliability.mae).toBeUndefined();
  });
  it("нулевой факт не превращается в нулевую относительную ошибку", () => {
    const r = forecast(history([1, 1, 1, 1, 0]), 1)?.reliability;
    expect(r?.mae).toBe(1);
    expect(r?.wape).toBeUndefined();
  });
  it("показывает диапазон только при десяти проверках и ненулевом разбросе", () => {
    const sample = history([2, 4, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0]);
    expect(forecast(sample, 2)?.reliability.range).toBeUndefined();
    expect(forecast(history(Array(20).fill(100)), 1)?.reliability.range).toBeUndefined();
    const fc = forecast(sample, 1);
    const errors = fc?.reliability.checks.map((x) => Math.abs(x.error)).sort((a, b) => a - b) ?? [];
    expect(errors).toHaveLength(10);
    expect(fc?.reliability.range).toEqual({ low: 0, high: errors[7] });
  });
});
