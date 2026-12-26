import type { Schemas } from "@/shared/api/client";
import type { Observation } from "@/shared/registry";

export type Site = { name: string; lon: number; lat: number };
export const key = (point: Site) => `${point.lon}:${point.lat}`;
export type Matrix = Schemas["MatrixResult"]["rows"];

function loadTime(rows: Matrix, source: number, target: number) {
  const value = rows[source]?.[target]?.timeS;
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : Infinity;
}

function evaluate(rows: Matrix, chosen: number[], targets: number, cutoff: number) {
  let unreachable = 0;
  let late = 0;
  let elapsed = 0;
  const stops = Array.from({ length: targets }, (_, target) => {
    const choices = chosen
      .map((s) => ({ s, seconds: loadTime(rows, s, target) }))
      .filter((x) => Number.isFinite(x.seconds))
      .sort((a, b) => a.seconds - b.seconds);
    const primary = choices[0];
    const backup = choices[1];
    if (!primary) unreachable++;
    else {
      elapsed += primary.seconds;
      if (primary.seconds > cutoff) late++;
    }
    return { target, primary, backup };
  });
  const reachable = targets - unreachable;
  return { chosen, unreachable, late, elapsed, stops, reachable, mean: reachable ? elapsed / reachable : null };
}

// Перебор всех сочетаний в пределах десяти площадок. Сравнение по суммарному
// времени отдельно от покрытия не позволит «выиграть», потеряв дальние адреса.
export function locate(rows: Matrix, count: number, targets: number, minutes: number) {
  if (
    rows.length > 10 ||
    count < 1 ||
    count > rows.length ||
    !Number.isInteger(count) ||
    targets < 1 ||
    targets > 50 ||
    minutes < 1 ||
    !Number.isFinite(minutes)
  )
    return;
  const results: ReturnType<typeof evaluate>[] = [];
  function visit(start: number, picked: number[]) {
    if (picked.length === count) {
      results.push(evaluate(rows, picked, targets, minutes * 60));
      return;
    }
    for (let i = start; i <= rows.length - count + picked.length; i++) visit(i + 1, [...picked, i]);
  }
  visit(0, []);
  results.sort((a, b) => a.unreachable - b.unreachable || a.late - b.late || a.elapsed - b.elapsed);
  const best = results[0];
  if (!best?.reachable) return;
  const outages = best.chosen.map((s) => {
    const fallback = evaluate(
      rows,
      best.chosen.filter((id) => id !== s),
      targets,
      minutes * 60,
    );
    const affected = best.stops.filter((x) => x.primary?.s === s);
    return {
      s,
      covered: affected.length,
      lost: fallback.unreachable - best.unreachable,
      outside: fallback.unreachable + fallback.late - best.unreachable - best.late,
      delay: affected.reduce((sum, x) => sum + (x.backup && x.primary ? x.backup.seconds - x.primary.seconds : 0), 0),
    };
  });
  return { best, outages, results };
}

export function warehouseCandidates(snapshot: Observation[]): Site[] {
  const used = new Set<string>();
  const result: Site[] = [];
  const stores = snapshot
    .filter((x) => (x.type === "warehouse" || x.type === "cold_storage") && x.district && x.floors && x.floors > 0)
    .sort((a, b) => (b.floors ?? 0) - (a.floors ?? 0));
  for (const item of stores) {
    const site = { name: item.name ?? item.address ?? `Склад ${item.id.slice(-6)}`, lon: item.lon, lat: item.lat };
    if (!item.district || used.has(item.district) || result.some((s) => key(s) === key(site))) continue;
    result.push(site);
    used.add(item.district);
    if (result.length === 10) break;
  }
  return result;
}
