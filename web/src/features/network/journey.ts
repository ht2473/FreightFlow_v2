import { z } from "zod";
import type { Schemas } from "@/shared/api/client";

const field = z.string().max(48);
export const vehicleFields = z.object({
  grossT: field,
  payloadT: field,
  axleLoadT: field,
  heightM: field,
  widthM: field,
  lengthM: field,
  ecoClass: field,
  hazmat: z.string().regex(/^(1)?$/),
});
export const passKeys = z.array(z.string().regex(/^(sk|ttk|mkad):(day|night)$/)).max(6);
export const rateFields = z.object({ consumption: field, price: field, perHour: field, perKm: field, fixed: field });
export const windowFields = z.object({ from: field, to: field, service: field });
export type VehicleFields = z.infer<typeof vehicleFields>;
export type WindowFields = z.infer<typeof windowFields>;
export type Rates = z.infer<typeof rateFields>;
export const emptyWindow: WindowFields = { from: "", to: "", service: "" };
export const emptyRates: Rates = { consumption: "", price: "", perHour: "", perKm: "", fixed: "" };

export function parseRate(value: string) {
  const clean = value.trim().replace(",", ".");
  if (!clean) return 0;
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(clean)) return null;
  const n = Number(clean);
  return n <= 1e9 ? n : null;
}

function optional(value: string, low: number, high: number) {
  if (!value.trim()) return undefined;
  const v = parseRate(value);
  return v !== null && v >= low && v <= high ? v : null;
}

export function asVehicle(fields: VehicleFields): Schemas["VehicleParams"] | null {
  const grossT = optional(fields.grossT, 0.5, 100);
  const heightM = optional(fields.heightM, 1, 6);
  const widthM = optional(fields.widthM, 1, 4);
  const lengthM = optional(fields.lengthM, 2, 30);
  const payloadT = optional(fields.payloadT, 0, 80);
  const axleLoadT = optional(fields.axleLoadT, 0, 20);
  const ecoClass = optional(fields.ecoClass, 0, 6);
  if (
    !grossT ||
    !heightM ||
    !widthM ||
    !lengthM ||
    payloadT === null ||
    axleLoadT === null ||
    ecoClass === null ||
    (ecoClass !== undefined && !Number.isInteger(ecoClass)) ||
    (payloadT ?? 0) > grossT ||
    (axleLoadT ?? 0) > grossT
  )
    return null;
  return { grossT, heightM, widthM, lengthM, payloadT, axleLoadT, ecoClass, hazmat: fields.hazmat === "1" };
}

export function moscowInput(iso: string) {
  return new Date(Date.parse(iso) + 3 * 3600_000).toISOString().slice(0, 16);
}

export function moscowISO(input: string) {
  const dt = Date.parse(`${input}+03:00`);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input) || !Number.isFinite(dt)) return "";
  const iso = new Date(dt).toISOString();
  return moscowInput(iso) === input ? iso : "";
}

export function clock(iso: string) {
  const t = moscowInput(iso);
  return `${t.slice(8, 10)}.${t.slice(5, 7)} ${t.slice(11)}`;
}

/** Секунды от отправления. Окно ограничивает начало обслуживания. */
export type Stop = { open: number; close: number; service: number };
export function parseWindows(fields: WindowFields[], departure: string): Stop[] | null {
  const start = Date.parse(departure);
  if (!Number.isFinite(start)) return null;
  const stops: Stop[] = [];
  for (const w of fields) {
    const open = w.from ? (Date.parse(moscowISO(w.from)) - start) / 1000 : 0;
    const close = w.to ? (Date.parse(moscowISO(w.to)) - start) / 1000 : Infinity;
    const minutes = parseRate(w.service);
    if (
      Number.isNaN(open) ||
      Number.isNaN(close) ||
      (w.from && open > close) ||
      minutes === null ||
      !Number.isInteger(minutes) ||
      minutes > 1440
    )
      return null;
    stops.push({ open, close, service: minutes * 60 });
  }
  return stops;
}

export function timetable(legs: number[], stops: Stop[]) {
  if (legs.length !== stops.length - 1) return null;
  let elapsed = 0;
  const rows = [];
  for (const [i, travel] of legs.entries()) {
    const stop = stops[i + 1];
    if (!stop || !Number.isFinite(travel) || travel < 0) return null;
    const arrival = elapsed + travel;
    const begin = Math.max(arrival, stop.open);
    elapsed = begin + stop.service;
    rows.push({
      arrival,
      wait: begin - arrival,
      late: Math.max(0, begin - stop.close),
      service: stop.service,
      end: elapsed,
    });
  }
  return { rows, elapsed, late: rows.filter((r) => r.late > 0).length };
}

export function cost(rates: Rates, distance: number, seconds: number, toll: string) {
  const consumption = parseRate(rates.consumption);
  const price = parseRate(rates.price);
  const hourly = parseRate(rates.perHour);
  const mileage = parseRate(rates.perKm);
  const fixed = parseRate(rates.fixed);
  const fees = parseRate(toll);
  if (consumption === null || price === null || hourly === null || mileage === null || fixed === null || fees === null)
    return null;
  const litres = (distance * consumption) / 100;
  const fuel = litres * price;
  const time = (seconds * hourly) / 3600;
  const wear = mileage * distance;
  const total = fuel + time + fees + fixed + wear;
  return { litres, fuel, time, wear, fees, fixed, total };
}

type Matrix = Schemas["MatrixResult"]["rows"];
export const exactLimit = 12;

/**
 * Старт и финиш фиксированы. Для каждого подмножества и последней точки достаточно
 * самого раннего выезда: при статической матрице ранняя машина всегда может подождать.
 */
export function optimize(rows: Matrix, stops: Stop[]) {
  const end = stops.length - 1;
  if (end < 2 || end > 24) return null;
  const original = stops.map((_, i) => i);
  function visit(from: number, to: number, elapsed: number) {
    const stop = stops[to];
    const travel = rows[from]?.[to]?.timeS;
    if (!stop || travel === undefined || travel < 0 || !Number.isFinite(travel)) return Infinity;
    const at = Math.max(elapsed + travel, stop.open);
    return at > stop.close ? Infinity : at + stop.service;
  }
  function finish(order: number[]) {
    let prev = 0,
      t = 0;
    for (const to of order.slice(1)) {
      t = visit(prev, to, t);
      prev = to;
    }
    return t;
  }
  const before = finish(original);
  let best = before,
    order = original;
  const exact = end - 1 <= exactLimit;
  if (exact) {
    const size = 1 << (end - 1);
    const time = new Float64Array(size * end).fill(Infinity);
    const previous = new Int16Array(size * end);
    time[0] = 0;
    for (let mask = 0; mask < size; mask++) {
      for (let last = 0; last < end; last++) {
        const elapsed = time[mask * end + last] ?? Infinity;
        if (!Number.isFinite(elapsed) || elapsed >= best) continue;
        if (mask === size - 1) {
          const done = visit(last, end, elapsed);
          if (done >= best) continue;
          best = done;
          const reversed = [end];
          let stop = last,
            state = mask;
          while (stop > 0) {
            reversed.push(stop);
            const parent = previous[state * end + stop] ?? 0;
            state ^= 1 << (stop - 1);
            stop = parent;
          }
          order = [...reversed, 0].reverse();
          continue;
        }
        for (let next = 1; next < end; next++) {
          const bit = 1 << (next - 1);
          if (mask & bit) continue;
          const idx = (mask | bit) * end + next;
          const depart = visit(last, next, elapsed);
          if (depart < (time[idx] ?? Infinity)) {
            time[idx] = depart;
            previous[idx] = last;
          }
        }
      }
    }
  } else {
    // Для длинных рейсов используем несколько стартовых порядков и перенос одной остановки.
    const middle = original.slice(1, end);
    const starts = [
      original,
      [0, ...middle.slice().sort((a, b) => (stops[a]?.close ?? Infinity) - (stops[b]?.close ?? Infinity)), end],
    ];
    for (const first of middle) {
      const rest = new Set(middle);
      rest.delete(first);
      let prev = first,
        t = visit(0, first, 0);
      const greedy = [0, first];
      while (rest.size) {
        let next = 0,
          soonest = Infinity;
        for (const candidate of rest) {
          const arrival = visit(prev, candidate, t);
          if (arrival < soonest) {
            next = candidate;
            soonest = arrival;
          }
        }
        if (!next) break;
        greedy.push(next);
        rest.delete(next);
        prev = next;
        t = soonest;
      }
      if (!rest.size) starts.push([...greedy, end]);
    }
    for (const start of starts) {
      const done = finish(start);
      if (done < best) {
        order = start;
        best = done;
      }
    }
    for (let step = 0; step < end; step++) {
      const base = order;
      for (let i = 1; i < end; i++) {
        for (let j = 1; j < end; j++) {
          if (i === j) continue;
          const candidate = base.slice();
          const [moved] = candidate.splice(i, 1);
          if (moved === undefined) continue;
          candidate.splice(j, 0, moved);
          const done = finish(candidate);
          if (done < best) {
            order = candidate;
            best = done;
          }
        }
      }
      if (base === order) break;
    }
  }
  if (!Number.isFinite(best)) return null;
  return { before, after: best, order, exact };
}
