import type { Schemas } from "@/shared/api/client";
import { forecast, warehousePlan } from "./forecast";

export function classifyDemand(
  area: number | undefined,
  estimate: number,
  rate: number,
  range?: { low: number; high: number },
) {
  if (area === undefined) return "Уточнить площадь";
  if (!range) return "Мало наблюдений";
  if (area < (range.low * rate) / 1000) return "Устойчивый дефицит";
  if (area >= (range.high * rate) / 1000) return "Запас площади";
  return area < (estimate * rate) / 1000 ? "Возможен дефицит" : "Проверить запас";
}

export function riskRows(rows: Schemas["TerritoryRow"][], step: number, norm: number) {
  const result = warehousePlan(rows, step, norm);
  const byID = new Map(rows.map((r) => [r.id, r]));
  return result.plan.flatMap((r) => {
    const projection = forecast(byID.get(r.id)?.residentsByYear ?? [], step);
    if (!projection) return [];
    const { range, checks, mae, baselineMAE } = projection.reliability;
    const gap = (n: number) => (r.area === undefined ? null : Math.max(0, (n * norm) / 1000 - r.area));
    const risk = classifyDemand(r.area, projection.estimate, norm, range);
    return [
      {
        ...r,
        risk,
        checks: checks.length,
        low: range ? gap(range.low) : null,
        high: range ? gap(range.high) : null,
        error: mae === undefined ? null : (mae * norm) / 1000,
        weak: mae !== undefined && baselineMAE !== undefined && mae > baselineMAE,
      },
    ];
  });
}
