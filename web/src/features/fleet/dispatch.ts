import { redirectToLogin, type Schemas } from "@/shared/api/client";
import { type Itinerary, tripLink } from "../network/itinerary";
import { emptyWindow, moscowInput, moscowISO } from "../network/journey";

export type Point = { label: string; lon: number; lat: number };
export type Capacity = { kg: number; liters: number };
export type Vehicle = Capacity & { id: string; name: string; profile: string; offline: boolean; passes?: string[] };
export type Planning = {
  end: string;
  break: string;
  breakMin: number;
  reloadMin: number;
  maxRuns: number;
  perKm: number;
  perHour: number;
};
export type Schedule = {
  departure: string;
  returnAt: string;
  distanceKm: number;
  cost: number;
  stops: { id: string; arrival: string; departure: string }[];
};
export type Order = Capacity & {
  depotId?: string;
  from?: string;
  serviceMin?: number;
  pinned?: string;
  id: string;
  number: string;
  point: Point;
  due: string;
  canceled: boolean;
  delivered?: string;
};
export type DriverEvent = {
  id: string;
  orderId: string;
  kind: "arrived" | "unloading" | "issue" | "delivered";
  at: string;
  driverId?: string;
  reason?: "closed" | "absent" | "traffic" | "vehicle" | "rejected";
};
export type DriverPosition = { lon: number; lat: number; accuracy: number; at: string };
export type Trip = {
  id?: string;
  depotId?: string;
  schedule?: Schedule;
  driverId?: string;
  assignment?: string;
  events?: DriverEvent[];
  position?: DriverPosition;
  vehicleId: string;
  dispatcher: string;
  stops: string[];
  started?: string;
  finished?: string;
};
export type Profile = Schemas["VehicleProfile"];
export type Board = {
  preview?: string;
  planning?: Planning;
  unplanned?: Record<string, string>;
  depots?: (Point & { id: string })[];
  revision: number;
  editable: boolean;
  vehicles: Vehicle[];
  members: { id: string; name: string }[];
  drivers?: { id: string; name: string }[];
  dates: string[];
  depot?: Point;
  departure: string;
  orders: Order[];
  trips: Trip[];
};
export type Edit = {
  preview?: string;
  planning?: Planning;
  serviceMin?: number;
  from?: string;
  depotId?: string;
  tripId?: string;
  passes?: string[];
  driverId?: string;
  assignment?: string;
  event?: DriverEvent;
  position?: DriverPosition;
  action: string;
  id?: string;
  vehicleId?: string;
  dispatcher?: string;
  point?: Point;
  clock?: string;
  name?: string;
  profile?: string;
  kg?: number;
  liters?: number;
};

export const tripId = (trip: Trip) => trip.id ?? trip.vehicleId;
export const tripDepot = (board: Board, trip: Pick<Trip, "depotId">) =>
  trip.depotId ? board.depots?.find((d) => d.id === trip.depotId) : board.depot;
export function vehiclePasses(keys: string[]): Schemas["VehiclePass"][] {
  return keys.map((p) => {
    const [zone, kind] = p.split(":") as [Schemas["VehiclePass"]["zone"], Schemas["VehiclePass"]["kind"]];
    return { zone, kind };
  });
}

export type Assignment = {
  space: string;
  name: string;
  organization: string;
  date: string;
  trips: number;
  active: number;
};

async function fleetRequest<T>(path: string, signal?: AbortSignal, command?: Edit & { revision: number }): Promise<T> {
  const res = await fetch(path, {
    signal,
    cache: "no-store",
    method: command ? "POST" : "GET",
    headers: command ? { "Content-Type": "application/json", "X-FreightFlow-Action": "fleet" } : undefined,
    body: command ? JSON.stringify(command) : undefined,
  });
  if (res.status === 401) redirectToLogin();
  if (!res.ok) throw await res.json().catch(() => null);
  return res.json();
}

export function dispatch(
  space: string,
  day: string,
  signal?: AbortSignal,
  command?: Edit & { revision: number },
): Promise<Board> {
  return fleetRequest(`/api/v1/fleet/${space}/${day}`, signal, command);
}

export function drive(
  space: string,
  day: string,
  signal?: AbortSignal,
  command?: Edit & { revision: number },
): Promise<Board> {
  return fleetRequest(`/api/driver/${encodeURIComponent(space)}/${encodeURIComponent(day)}`, signal, command);
}

export async function assignments(signal?: AbortSignal) {
  const data = await fleetRequest<{ assignments: Assignment[] }>("/api/driver/assignments", signal);
  return data.assignments ?? [];
}

export const today = () => moscowInput(new Date().toISOString()).slice(0, 10);
export const displayDate = (day: string) => day.split("-").reverse().join(".");
export const clock = (iso: string, day: string) => {
  const t = moscowInput(iso);
  return (t.startsWith(day) ? "" : `${displayDate(t.slice(0, 10))} `) + t.slice(11);
};
export function deviation(actual: string, day: string, planned: string) {
  return Math.trunc((Date.parse(actual) - Date.parse(moscowISO(`${day}T${planned}`))) / 60000);
}

export function cargo(orders: Order[]): Capacity {
  return orders.reduce((a, x) => ({ kg: a.kg + x.kg, liters: a.liters + x.liters }), { kg: 0, liters: 0 });
}

export function tripPlan(
  day: string,
  board: Board,
  vehicle: Vehicle,
  profile: Profile,
  orders: Order[],
): Itinerary | null {
  const first = orders[0];
  if (!first) return null;
  const depot = tripDepot(board, first);
  if (!depot) return null;
  const trip = board.trips.find((t) => t.vehicleId === vehicle.id && t.stops.includes(first.id));
  return {
    points: [depot, ...orders.map((o) => o.point)].map((p) => [p.lon, p.lat]),
    fields: {
      grossT: String(profile.grossT),
      payloadT: String(vehicle.kg / 1000),
      axleLoadT: String(profile.axleLoadT),
      heightM: String(profile.heightM),
      widthM: String(profile.widthM),
      lengthM: String(profile.lengthM),
      ecoClass: String(profile.ecoClass),
      hazmat: profile.hazmat ? "1" : "",
    },
    passes: vehicle.passes ?? [],
    departure: moscowISO(`${day}T${trip?.schedule?.departure ?? board.departure}`),
    windows: [
      emptyWindow,
      ...orders.map((o) => ({
        from: o.from ? `${day}T${o.from}` : "",
        service: String(o.serviceMin ?? 0),
        to: `${day}T${o.due}`,
      })),
    ],
  };
}

export function itinerary(day: string, board: Board, vehicle: Vehicle, profile: Profile, orders: Order[]) {
  const plan = tripPlan(day, board, vehicle, profile, orders);
  return plan ? tripLink(plan) : "";
}
