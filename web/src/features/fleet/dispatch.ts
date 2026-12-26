import { redirectToLogin, type Schemas } from "@/shared/api/client";
import { type Itinerary, tripLink } from "../network/itinerary";
import { emptyWindow, moscowInput, moscowISO } from "../network/journey";

export type Point = { label: string; lon: number; lat: number };
export type Capacity = { kg: number; liters: number };
export type Vehicle = Capacity & { id: string; name: string; profile: string; offline: boolean };
export type Order = Capacity & {
  id: string;
  number: string;
  point: Point;
  due: string;
  canceled: boolean;
  delivered?: string;
};
export type Trip = { vehicleId: string; dispatcher: string; stops: string[]; started?: string; finished?: string };
export type Profile = Schemas["VehicleProfile"];
export type Board = {
  revision: number;
  editable: boolean;
  vehicles: Vehicle[];
  members: { id: string; name: string }[];
  dates: string[];
  depot?: Point;
  departure: string;
  orders: Order[];
  trips: Trip[];
};
export type Edit = {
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

export async function dispatch(
  space: string,
  day: string,
  signal?: AbortSignal,
  command?: Edit & { revision: number },
): Promise<Board> {
  const res = await fetch(`/api/v1/fleet/${space}/${day}`, {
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
  if (!board.depot || orders.length === 0) return null;
  return {
    points: [board.depot, ...orders.map((o) => o.point)].map((p) => [p.lon, p.lat]),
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
    passes: [],
    departure: moscowISO(`${day}T${board.departure}`),
    windows: [emptyWindow, ...orders.map((o) => ({ ...emptyWindow, to: `${day}T${o.due}` }))],
  };
}

export function itinerary(day: string, board: Board, vehicle: Vehicle, profile: Profile, orders: Order[]) {
  const plan = tripPlan(day, board, vehicle, profile, orders);
  return plan ? tripLink(plan) : "";
}
