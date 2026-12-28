export type Point = [number, number];
type Zone = { node: number; name: string; facilities: number; buildings: number; point: Point; offset: number };
export type Link = {
  id: number;
  name: string;
  from: number;
  to: number;
  km: number;
  lanes: number;
  minutes: number;
  local: boolean;
  line: Point[];
  point: Point;
};
export type Network = {
  version: number;
  builtAt: string;
  profile: string;
  zones: Zone[];
  links: Link[];
  excluded: string[];
};
export type Assumptions = {
  trips: number;
  capacity: number;
  factor: number | null;
  decay: number;
  weight: "facilities" | "buildings";
};
export type Change =
  | { kind: "ban"; id: number }
  | { kind: "junction"; id: number; lanes: number; minutes: number }
  | { kind: "road"; from: number; to: number; km: number; speed: number; lanes: number };
export type Plan = { name: string; changes: Change[] };
export type ModelRequest = { net: Network; input: Assumptions; plans: Plan[] };
export type Summary = {
  served: number;
  lost: number;
  km: number;
  hours: number;
  emissions: number | null;
  critical: number;
  peak: number;
};
export type Run = Summary & {
  name: string;
  flow: Float64Array;
  minutes: Float64Array;
  unserved: Uint8Array;
  travel: Float64Array;
  mileage: Float64Array;
};
export type Result = { od: Float64Array; runs: Run[]; sensitivity: (Summary & { name: string })[] };
export type Reply = Result | { error: string };

export function distance(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a[1] - b[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((a[0] - b[0]) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function applyPlan(net: Network, changes: Change[]) {
  const links = net.links.slice();
  for (const c of changes) {
    if (c.kind === "road") {
      const a = net.zones[c.from],
        b = net.zones[c.to];
      if (!a || !b || a === b || !(c.km >= distance(a.point, b.point)) || !(c.speed > 0 && c.lanes > 0))
        throw Error("Проверьте длину новой дороги и её концы.");
      for (const [source, target] of [
        [a, b],
        [b, a],
      ] as const) {
        links.push({
          id: 0,
          name: `Проект · ${source.name} → ${target.name}`,
          from: source.node,
          to: target.node,
          km: c.km,
          lanes: c.lanes,
          minutes: (c.km * 60) / c.speed,
          local: false,
          point: [(a.point[0] + b.point[0]) / 2, (a.point[1] + b.point[1]) / 2],
          line: [source.point, target.point],
        });
      }
    } else {
      const idx = links.findIndex((l) => l.id === c.id);
      const link = links[idx];
      if (!link || !c.id) throw Error("Участок не найден в графе.");
      links[idx] = c.kind === "ban" ? { ...link, minutes: Infinity } : { ...link, lanes: c.lanes, minutes: c.minutes };
    }
  }
  return links;
}

export function linkTime(link: Link, flow: number, capacity: number) {
  const ratio = flow / ((link.lanes || 1) * capacity);
  return link.minutes * (1 + 0.15 * ratio ** 4);
}

// Плотная нумерация только для узлов рассматриваемых коридоров.
// Очередь хранит один элемент на узел и обновляется при улучшении пути.
class Graph {
  private readonly targets: number[];
  private readonly outgoing: number[][] = [];
  private readonly vertices = new Map<number, number>();
  private readonly dest: number[];
  private readonly dist: Float64Array;
  private readonly prev: Int32Array;
  private readonly index: Int32Array;
  private readonly heap: number[] = [];
  private readonly links: Link[];
  private readonly origin: number[];
  private vertex(n: number) {
    const stored = this.vertices.get(n);
    if (stored !== undefined) return stored;
    const v = this.outgoing.length;
    this.outgoing.push([]);
    this.vertices.set(n, v);
    return v;
  }
  constructor(net: Network, links: Link[]) {
    this.links = links;
    this.targets = net.zones.map((z) => this.vertex(z.node));
    this.origin = links.map((l) => this.vertex(l.from));
    this.dest = links.map((l) => this.vertex(l.to));
    this.origin.forEach((v, i) => {
      this.outgoing[v]?.push(i);
    });
    this.dist = new Float64Array(this.vertices.size);
    this.prev = new Int32Array(this.vertices.size);
    this.index = new Int32Array(this.vertices.size);
  }
  private set(i: number, v: number) {
    this.heap[i] = v;
    this.index[v] = i;
  }
  private improve(v: number, d: number) {
    this.dist[v] = d;
    const index = this.index[v] ?? -1;
    let i = index === -1 ? this.heap.length : index;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      const p = this.heap[parent];
      if (p === undefined || (this.dist[p] ?? Infinity) <= d) break;
      this.set(i, p);
      i = parent;
    }
    this.set(i, v);
  }
  private pop() {
    const root = this.heap[0],
      v = this.heap.pop();
    if (root === undefined || v === undefined) throw Error("Очередь пуста.");
    let i = 0;
    if (this.heap.length) {
      while (i * 2 + 1 < this.heap.length) {
        let j = i * 2 + 1;
        const a = this.heap[j],
          b = this.heap[j + 1];
        if (a === undefined) break;
        if (b !== undefined && (this.dist[b] ?? Infinity) < (this.dist[a] ?? Infinity)) j++;
        const next = this.heap[j];
        if (next === undefined || (this.dist[v] ?? Infinity) <= (this.dist[next] ?? Infinity)) break;
        this.set(i, next);
        i = j;
      }
      this.set(i, v);
    }
    return root;
  }
  visit(costs: Float64Array, each: (idx: number, time: number, trace: (f: (e: number) => void) => void) => void) {
    this.targets.forEach((s, i) => {
      this.dist.fill(Infinity);
      this.index.fill(-1);
      this.improve(s, 0);
      while (this.heap.length) {
        const v = this.pop();
        for (const e of this.outgoing[v] ?? []) {
          const w = this.dest[e],
            link = this.links[e];
          if (w === undefined || !link) continue;
          const d = (this.dist[v] ?? Infinity) + (costs[e] ?? Infinity) * (link.local ? 5 : 1);
          if (d < (this.dist[w] ?? Infinity)) {
            this.prev[w] = e;
            this.improve(w, d);
          }
        }
      }
      this.targets.forEach((t, j) => {
        if (i === j) return;
        const d = this.dist[t] ?? Infinity;
        each(i * this.targets.length + j, d, (f) => {
          if (!Number.isFinite(d)) return;
          for (let v = t; v !== s; ) {
            const e = this.prev[v];
            if (e === undefined) throw Error("Не удалось восстановить путь.");
            f(e);
            v = this.origin[e] ?? s;
          }
        });
      });
    });
  }
}

export function demand(net: Network, input: Assumptions) {
  const n = net.zones.length;
  const od = new Float64Array(n * n);
  let sum = 0;
  const graph = new Graph(net, net.links);
  graph.visit(
    Float64Array.from(net.links, (l) => l.minutes),
    (i, t) => {
      const a = net.zones[Math.floor(i / n)],
        b = net.zones[i % n];
      if (!a || !b || !Number.isFinite(t)) return;
      const w = a[input.weight] * b[input.weight] * Math.exp(-t / input.decay);
      od[i] = w;
      sum += w;
    },
  );
  if (!Number.isFinite(sum) || sum <= 0) throw Error("Нет пар с достаточными данными. Выберите другой показатель.");
  return od.map((w) => (w * input.trips) / sum);
}

export function assign(net: Network, input: Assumptions, od: Float64Array, plan: Plan): Run {
  const links = applyPlan(net, plan.changes);
  const graph = new Graph(net, links);
  const flow = new Float64Array(links.length);
  const unavailable = new Uint8Array(od.length);
  const paths = Array.from(od, () => [] as number[]);
  const costs = () => Float64Array.from(links, (l, i) => linkTime(l, flow[i] ?? 0, input.capacity));
  // В пределах порции все отправители видят одинаковые времена проезда.
  const batches = 5;
  for (let b = 0; b < batches; b++) {
    graph.visit(costs(), (idx, time, trace) => {
      const trips = (od[idx] ?? 0) / batches;
      if (!Number.isFinite(time)) {
        unavailable[idx] = 1;
        return;
      }
      trace((e) => {
        flow[e] = (flow[e] ?? 0) + trips;
        if (trips > 0) paths[idx]?.push(e);
      });
    });
  }
  const minutes = costs();
  // Для пары усредняем пять порций по их фактическим модельным путям при итоговой нагрузке.
  const travel = Float64Array.from(paths, (path) => path.reduce((sum, e) => sum + (minutes[e] ?? 0), 0) / batches);
  const mileage = Float64Array.from(paths, (path) => path.reduce((sum, e) => sum + (links[e]?.km ?? 0), 0) / batches);
  let km = 0,
    hours = 0,
    critical = 0,
    peak = 0;
  links.forEach((l, i) => {
    const f = flow[i] ?? 0;
    if (!f) return;
    km += l.km * f;
    hours += (f * (minutes[i] ?? 0)) / 60;
    const ratio = f / ((l.lanes || 1) * input.capacity);
    if (ratio >= 1) critical++;
    peak = Math.max(peak, ratio * 100);
  });
  const lost = od.reduce((s, n, i) => s + (unavailable[i] ? n : 0), 0);
  const served = od.reduce((s, n, i) => s + (unavailable[i] ? 0 : n), 0);
  return {
    name: plan.name,
    flow,
    minutes,
    travel,
    mileage,
    unserved: unavailable,
    served,
    lost,
    km,
    hours,
    critical,
    peak,
    emissions: input.factor === null ? null : (km * input.factor) / 1000,
  };
}

export function simulate({ net, input, plans }: ModelRequest): Result {
  if (!(input.trips > 0 && input.capacity > 0 && input.decay > 0 && (input.factor === null || input.factor > 0)))
    throw Error("Параметры расчёта должны быть положительными.");
  const od = demand(net, input);
  const base = { name: "Исходная сеть", changes: [] };
  const runs = [base, ...plans].map((plan) => assign(net, input, od, plan));
  const sensitivity = [
    ["Спрос −20 %", 0.8, 1],
    ["Спрос +20 %", 1.2, 1],
    ["Пропускная способность −20 %", 1, 0.8],
    ["Пропускная способность +20 %", 1, 1.2],
  ] as const;
  return {
    od,
    runs,
    sensitivity: sensitivity.map(([name, volume, capacity]) => {
      const { served, lost, hours, km, critical, peak, emissions } = assign(
        net,
        { ...input, capacity: input.capacity * capacity },
        od.map((n) => n * volume),
        base,
      );
      return { name, served, lost, hours, km, critical, peak, emissions };
    }),
  };
}
