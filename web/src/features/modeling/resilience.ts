import { type Assumptions, assign, type Network, type Run } from "./model";

export type StressInput = {
  net: Network;
  input: Assumptions;
  od: Float64Array;
  run: Run;
  selected: number;
  both: boolean;
  limit: number;
};
export type Impact = {
  index: number;
  lost: number;
  demand: number;
  before: number;
  after: number;
  delay: number;
  km: number;
  overload: number;
  worst: { index: number; lost: boolean; minutes: number; trips: number }[];
};
export type StressReply = { rows: Impact[] } | { error: string };

export function stress({ net, input, od, run, selected, both, limit }: StressInput): Impact[] {
  const candidates = net.links
    .map((link, index) => ({ link, index, flow: run.flow[index] ?? 0 }))
    .filter(
      ({ link, index, flow }) =>
        link.id && Number.isFinite(link.minutes) && (selected < 0 ? flow > 0 : index === selected),
    );
  const seen = new Set<number>();
  const rows: Impact[] = [];
  for (const { link, index } of candidates.sort((a, b) => b.flow - a.flow)) {
    const key = both ? Math.abs(link.id) : link.id;
    if (seen.has(key)) continue;
    seen.add(key);
    const closed = net.links.filter((l) => l.id === link.id || (both && l.id === -link.id));
    const next = assign(net, input, od, {
      name: "Перекрытие",
      changes: closed.map((l) => ({ kind: "ban", id: l.id })),
    });
    let lost = 0,
      demand = 0,
      before = 0,
      after = 0,
      delay = 0,
      km = 0;
    const affected: Impact["worst"] = [];
    od.forEach((trips, i) => {
      if (!trips || run.unserved[i]) return;
      demand += trips;
      const a = run.travel[i] ?? 0,
        b = next.travel[i] ?? 0;
      if (a <= limit) before += trips;
      if (next.unserved[i]) {
        lost += trips;
        affected.push({ index: i, lost: true, minutes: 0, trips });
        return;
      }
      if (b <= limit) after += trips;
      delay += (trips * (b - a)) / 60;
      km += trips * ((next.mileage[i] ?? 0) - (run.mileage[i] ?? 0));
      if (b - a > 0.01) affected.push({ index: i, lost: false, minutes: b - a, trips });
    });
    const worst = affected
      .sort(
        (a, b) =>
          Number(b.lost) - Number(a.lost) || (b.lost ? b.trips - a.trips : b.minutes * b.trips - a.minutes * a.trips),
      )
      .slice(0, 5);
    rows.push({ index, lost, demand, before, after, delay, km, overload: next.critical - run.critical, worst });
    if (rows.length === 5) break;
  }
  return rows.sort((a, b) => b.lost - a.lost || b.delay - a.delay);
}
