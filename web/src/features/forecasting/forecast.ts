import type { Schemas } from "@/shared/api/client";
import { supply } from "../territories/supply";

type Row = Schemas["TerritoryRow"];
type Sample = { year: number; value: number };

function linearFit(values: number[]) {
  const n = values.length;
  const center = (n - 1) / 2;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const slope = values.reduce((s, v, i) => s + (i - center) * (v - mean), 0) / ((n * (n * n - 1)) / 12);
  return (h: number) => Math.max(0, mean + slope * (center + h));
}

// Только последний непрерывный фрагмент. Первые три точки нужны для обучения,
// каждую следующую предсказываем, пользуясь только её предысторией.
export function forecast(data: Sample[], horizon: number) {
  const sorted = data
    .filter((x) => x.value >= 0 && Number.isFinite(x.value) && Number.isInteger(x.year))
    .sort((a, b) => a.year - b.year);
  const last = sorted.at(-1);
  if (!last || !Number.isInteger(horizon) || horizon < 1 || horizon > 5) return;
  let first = sorted.length - 1;
  while (first > 0 && sorted[first - 1]?.year === last.year - (sorted.length - first)) first--;
  const history = sorted.slice(first);
  if (history.length < 4) return;
  const values = history.map((x) => x.value);
  const validation = history.slice(3).map((actual, i) => {
    const prior = values.slice(0, i + 3);
    const trend = linearFit(prior)(1);
    const baseline = prior.at(-1) ?? 0;
    return { period: actual.year, actual: actual.value, trend, baseline };
  });
  // При проверке на h шагов выбор метода тоже делаем заново на дату расчёта.
  // Например, для проверки прогноза 2025 года из 2022-го не используем 2023 и 2024 годы.
  let trendError = 0;
  let baselineError = 0;
  const checks = validation.flatMap((v, i) => {
    trendError += Math.abs(v.actual - v.trend);
    baselineError += Math.abs(v.actual - v.baseline);
    const target = history[i + 3 + horizon];
    if (!target) return [];
    const useTrend = trendError < baselineError;
    const estimate = useTrend ? linearFit(values.slice(0, i + 4))(horizon) : v.actual;
    return [
      {
        origin: v.period,
        period: target.year,
        actual: target.value,
        estimate,
        baseline: v.actual,
        error: estimate - target.value,
        useTrend,
      },
    ];
  });
  const trendMAE = trendError / validation.length;
  const baselineMAE = baselineError / validation.length;
  const model = trendMAE < baselineMAE ? "trend" : "baseline";
  const predict = linearFit(values);
  const projection = Array.from({ length: horizon }, (_, index) => ({
    year: last.year + index + 1,
    value: model === "trend" ? predict(index + 1) : last.value,
  }));
  const estimate = projection.at(-1)?.value ?? 0;
  const errors = checks.map((x) => Math.abs(x.error)).sort((a, b) => a - b);
  const count = errors.length;
  const absolute = errors.reduce((a, b) => a + b, 0);
  const volume = checks.reduce((sum, c) => sum + c.actual, 0);
  const reference = checks.reduce((sum, c) => sum + Math.abs(c.actual - c.baseline), 0);
  // Эмпирический разброс на выбранном горизонте. На коротком ряду и при
  // нулевом разбросе границы создавали бы ложное впечатление точности.
  const radius = count >= 10 ? errors[Math.ceil(0.8 * count) - 1] : undefined;
  const reliability = {
    checks,
    mae: count ? absolute / count : undefined,
    baselineMAE: count ? reference / count : undefined,
    wape: volume ? (100 * absolute) / volume : undefined,
    range: radius && radius > 0 ? { low: Math.max(0, estimate - radius), high: estimate + radius } : undefined,
  };
  return {
    history,
    horizon,
    reliability,
    projection,
    model,
    trendMAE,
    baselineMAE,
    validation,
    mae: Math.min(trendMAE, baselineMAE),
    target: last.year + horizon,
    estimate,
  };
}

export function warehousePlan(rows: Row[], horizon: number, norm?: number, growth?: number) {
  const baseYear = Math.max(...rows.map((r) => r.populationYear ?? 0), 0);
  const known = rows.flatMap((row) => {
    const area = supply(row, null).area;
    return area !== undefined && row.populationYear === baseYear && row.population && row.population > 0
      ? [{ area, residents: row.population }]
      : [];
  });
  const people = known.reduce((sum, x) => sum + x.residents, 0);
  const average = people ? (known.reduce((sum, x) => sum + x.area, 0) * 1000) / people : 0;
  const rate = norm ?? average;
  const plan = rows
    .flatMap((row) => {
      const fc =
        growth === undefined
          ? forecast(row.residentsByYear ?? [], horizon)
          : row.population !== undefined &&
              row.population > 0 &&
              Number.isFinite(growth) &&
              growth >= -100 &&
              growth <= 100
            ? { target: baseYear + horizon, estimate: row.population * (1 + growth / 100) ** horizon }
            : undefined;
      if (!fc || !baseYear || fc.target !== baseYear + horizon || row.populationYear !== baseYear) return [];
      const area = supply(row, null).area;
      const need = rate > 0 ? (fc.estimate * rate) / 1000 : undefined;
      const gap = need !== undefined && area !== undefined ? Math.max(0, need - area) : undefined;
      return [
        {
          id: row.id,
          name: row.name,
          population: row.population,
          fc,
          area,
          need,
          gap,
          works: row.worksActive,
          warehouses: row.warehouses,
        },
      ];
    })
    .sort((a, b) => (b.gap ?? -1) - (a.gap ?? -1) || b.fc.estimate - a.fc.estimate);
  return { baseYear, plan, average, rate, known: known.length };
}

type Source = { period?: string; inputs: Record<string, unknown> };

// Считаем только кварталы с тремя наблюдениями. Отсутствие данных за месяц
// нельзя интерпретировать как отсутствие разрешений.
export function quarters(values: Source[], today: string) {
  const grouped = new Map<number, Map<number, number>>();
  const now = new Date(today);
  for (const row of values) {
    const n = row.inputs.logistics;
    if (!row.period || typeof n !== "number" || !Number.isFinite(n) || n < 0) continue;
    const t = new Date(row.period);
    const month = t.getUTCMonth();
    const year = t.getUTCFullYear();
    if (!Number.isFinite(year) || Date.UTC(year, month + 1, 1) > now.getTime()) continue;
    const key = year * 4 + Math.floor(month / 3);
    const q = grouped.get(key) ?? new Map<number, number>();
    q.set(month, n);
    grouped.set(key, q);
  }
  return [...grouped]
    .flatMap(([year, q]) => (q.size === 3 ? [{ year, value: [...q.values()].reduce((a, b) => a + b, 0) }] : []))
    .sort((a, b) => a.year - b.year);
}

export const quarterLabel = (v: number) => `${Math.floor(v / 4)} · ${(v % 4) + 1} кв.`;

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.floor(values.length / 2);
  return ((sorted[i] ?? 0) + (sorted[Math.floor((values.length - 1) / 2)] ?? 0)) / 2;
}

export function anomalies(values: { period: string; value: number; filled: boolean }[], season: number) {
  const result: { period: string; value: number; typical: number; delta: number }[] = [];
  let tested = 0;
  if (season <= 0 || !Number.isInteger(season)) return { rows: result, tested };
  for (let i = season * 6; i < values.length; i++) {
    const item = values[i];
    if (!item || item.filled) continue;
    const previous: number[] = [];
    for (let j = i - season; j >= 0 && previous.length < 8; j -= season) {
      const v = values[j];
      if (v && !v.filled) previous.push(v.value);
    }
    if (previous.length < 6) continue;
    tested++;
    const typical = median(previous);
    const mad = median(previous.map((v) => Math.abs(v - typical)));
    const delta = item.value - typical;
    if (Math.abs(delta) > 3.5 * 1.4826 * mad) result.push({ period: item.period, value: item.value, typical, delta });
  }
  return { rows: result.reverse(), tested };
}
