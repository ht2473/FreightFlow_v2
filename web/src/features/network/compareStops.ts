import type { Schemas } from "@/shared/api/client";
import type { Itinerary } from "./itinerary";
import { asVehicle, cost, type Rates, type Stop, timetable } from "./journey";

type Result = Schemas["RouteResult"];

export function withoutStop(plan: Itinerary, skip: number): Schemas["RouteRequest"] {
  const vehicle = asVehicle(plan.fields);
  if (!vehicle || !Number.isInteger(skip) || skip <= 0 || skip >= plan.points.length - 1)
    throw new Error("Проверьте параметры рейса и номер остановки.");
  return {
    points: plan.points.filter((_, i) => i !== skip).map(([lon, lat]) => ({ lon, lat })),
    vehicle,
    depart: plan.departure,
    passes: plan.passes.map((p) => {
      const [zone, kind] = p.split(":") as [Schemas["VehiclePass"]["zone"], Schemas["VehiclePass"]["kind"]];
      return { zone, kind };
    }),
    alternates: 0,
  };
}

export function travel(result: Result, index = 0) {
  const line = result.routes[index];
  if (!line || result.blocked.length) return;
  const zones = result.zones.filter((z) => line.crossedZones?.includes(z.zone));
  return {
    km: line.lengthKm,
    drive: line.timeS,
    legs: line.legTimesS,
    toll: line.hasToll,
    unknown: !line.crossedZones,
    conflict: zones.some((z) => z.forbidden),
    unconfirmed: zones.some((z) => z.unconfirmed),
  };
}

export type Travel = NonNullable<ReturnType<typeof travel>>;

function measures(route: Travel, stops: Stop[], rates: Rates) {
  const plan = timetable(route.legs ?? (stops.length === 2 ? [route.drive] : []), stops);
  const hasRate = Object.values(rates).some((x) => x.trim());
  const incomplete = Boolean(rates.price.trim()) !== Boolean(rates.consumption.trim());
  const amount = hasRate && !incomplete && plan ? cost(rates, route.km, plan.elapsed, "")?.total : undefined;
  return { km: route.km, drive: route.drive, elapsed: plan?.elapsed, late: plan?.late, amount };
}

export function impact(base: Travel, alternative: Travel, stops: Stop[], skip: number, rates: Rates) {
  const before = measures(base, stops, rates);
  const after = measures(
    alternative,
    stops.filter((_, i) => i !== skip),
    rates,
  );
  const diff = (a: number | undefined, b: number | undefined) =>
    a !== undefined && b !== undefined ? b - a : undefined;
  return {
    before,
    after,
    change: {
      km: after.km - before.km,
      drive: after.drive - before.drive,
      elapsed: diff(before.elapsed, after.elapsed),
      amount: diff(before.amount, after.amount),
    },
  };
}
