import type { Geometry, Position } from "geojson";
import type { Schemas } from "@/shared/api/client";
import { moscowISO } from "../network/journey";
import type { Order, Planning, Trip } from "./dispatch";
import { eventFor } from "./driverQueue";

export type Work = {
  id: string;
  place?: string;
  title: string;
  closure: boolean;
  geometry?: Geometry;
  start?: string;
  end?: string;
};
type Point = [number, number];
// Локальное приближение для поиска работ в 75 м от маршрута в Москве.
const metres = ([x = 0, y = 0]: Position): Point => [(x - 37.6) * 62600, (y - 55.75) * 111200];
function near([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) {
  const dx = bx - ax,
    dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2 <= 75 ** 2;
}
function side([a, b]: Point, [c, d]: Point, [x, y]: Point) {
  return (x - a) * (d - b) - (y - b) * (c - a);
}
function touches(a: Point, b: Point, c: Point, d: Point) {
  if (
    Math.max(a[0], b[0]) + 75 < Math.min(c[0], d[0]) ||
    Math.max(c[0], d[0]) + 75 < Math.min(a[0], b[0]) ||
    Math.max(a[1], b[1]) + 75 < Math.min(c[1], d[1]) ||
    Math.max(c[1], d[1]) + 75 < Math.min(a[1], b[1])
  )
    return false;
  return (
    (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) ||
    near(a, c, d) ||
    near(b, c, d) ||
    near(c, a, b) ||
    near(d, a, b)
  );
}
function closeTo(path: Point[], g: Geometry): boolean {
  function line(points: Position[]) {
    const p = points.map(metres);
    return p.some((a, i) => path.some((c, j) => touches(a, p[i + 1] ?? a, c, path[j + 1] ?? c)));
  }
  function polygon(rings: Position[][]) {
    if (rings.some(line)) return true;
    const start = path[0];
    if (!start) return false;
    const [x, y] = start;
    let inside = false;
    for (const ring of rings) {
      const points = ring.map(metres);
      points.forEach(([ax, ay], i) => {
        const b = points[i + 1];
        if (b && ay > y !== b[1] > y && x < ax + ((y - ay) * (b[0] - ax)) / (b[1] - ay)) inside = !inside;
      });
    }
    return inside;
  }
  switch (g.type) {
    case "Point":
      return line([g.coordinates]);
    case "MultiPoint":
      return g.coordinates.some((c) => line([c]));
    case "LineString":
      return line(g.coordinates);
    case "MultiLineString":
      return g.coordinates.some(line);
    case "Polygon":
      return polygon(g.coordinates);
    case "MultiPolygon":
      return g.coordinates.some(polygon);
    case "GeometryCollection":
      return g.geometries.some((part) => closeTo(path, part));
  }
}

export function alternatives(
  result: Schemas["RouteResult"],
  works: Work[] | undefined,
  order: Order,
  day: string,
  depart: string,
  rates?: Planning,
) {
  const start = Date.parse(depart);
  const due = Date.parse(moscowISO(`${day}T${order.due}`));
  return result.routes
    .map((route, index) => {
      const arrive = start + route.timeS * 1000;
      const path = route.coordinates.map(metres);
      const hits = works?.filter(
        (w) =>
          w.geometry &&
          (!w.start || Date.parse(w.start) <= arrive) &&
          (!w.end || Date.parse(w.end) + 86400000 > start) &&
          closeTo(path, w.geometry),
      );
      const forbidden =
        result.blocked.length > 0 || result.zones.some((z) => z.forbidden && route.crossedZones?.includes(z.zone));
      const check =
        !route.crossedZones || result.zones.some((z) => z.unconfirmed && route.crossedZones?.includes(z.zone));
      const cost =
        rates && (rates.perHour || rates.perKm)
          ? rates.perKm * route.lengthKm + (rates.perHour * route.timeS) / 3600
          : undefined;
      return {
        route,
        index,
        arrive: new Date(arrive).toISOString(),
        late: Math.max(0, Math.ceil((arrive - due) / 60000)),
        hits,
        closures: hits?.filter((w) => w.closure).length ?? 0,
        forbidden,
        check,
        cost,
      };
    })
    .sort(
      (a, b) =>
        Number(a.forbidden) - Number(b.forbidden) ||
        a.closures - b.closures ||
        Number(a.check) - Number(b.check) ||
        a.late - b.late ||
        (a.cost ?? 0) - (b.cost ?? 0) ||
        a.route.timeS - b.route.timeS,
    );
}

export function departurePoint(trip: Trip, orders: Order[], now: number) {
  const last = orders
    .filter((o) => o.delivered)
    .sort((a, b) => Date.parse(b.delivered ?? "") - Date.parse(a.delivered ?? ""))[0];
  const position = trip.position;
  if (
    position &&
    now - Date.parse(position.at) <= 15 * 60000 &&
    position.accuracy <= 250 &&
    (!last?.delivered || Date.parse(position.at) >= Date.parse(last.delivered))
  )
    return { ...position, label: "Точка водителя" };
  return last?.point;
}

export function alertsFor(trip: Trip, orders: Order[], day: string, departure: string, now: string) {
  const alerts: string[] = [];
  if (trip.finished) return alerts;
  if (!trip.driverId) alerts.push("Нет водителя");
  if (!trip.started && Date.parse(now) >= Date.parse(moscowISO(`${day}T${departure}`)) + 60000)
    alerts.push("Выезд задержан");
  for (const o of orders) {
    if (o.delivered) continue;
    const e = eventFor(trip, o.id);
    if (e?.kind === "issue") alerts.push(`${o.number} · проблема`);
    const arrival =
      e?.kind === "arrived" || e?.kind === "unloading"
        ? trip.events?.findLast((event) => event.orderId === o.id && event.kind === "arrived")?.at
        : undefined;
    if (Date.parse(arrival ?? now) >= Date.parse(moscowISO(`${day}T${o.due}`)) + 60000)
      alerts.push(`${o.number} · срок прошёл`);
  }
  return alerts;
}
