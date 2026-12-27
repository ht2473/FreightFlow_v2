import { z } from "zod";
import { type Board, type DriverEvent, type Order, type Trip, tripId } from "./dispatch";

export const issueReasons = {
  closed: "Проезд закрыт",
  traffic: "Затор",
  vehicle: "Неисправность машины",
  absent: "Нет получателя",
  rejected: "Отказ от приёмки",
};
const eventTitles = { arrived: "На месте", unloading: "Разгрузка", issue: "Проблема", delivered: "Доставлено" };
export function eventTitle(e: DriverEvent) {
  return e.kind === "issue" && e.reason ? issueReasons[e.reason] : eventTitles[e.kind];
}
export function eventFor(t: Trip, id: string) {
  return t.events?.findLast((e) => e.orderId === id);
}

export function driverOrders(board: Board, trip: Trip): Order[] {
  const orders = new Map(board.orders.map((o) => [o.id, o]));
  return trip.stops.flatMap((id) => orders.get(id) ?? []);
}

// Очередь вкладки хранит только идентификаторы и отметки, без адресов и геопозиции.
const row = z.object({
  tripId: z.string().min(1).max(128),
  vehicleId: z.uuid(),
  assignment: z.uuid(),
  event: z.object({
    id: z.uuid(),
    orderId: z.uuid(),
    at: z.iso.datetime(),
    kind: z.enum(["arrived", "unloading", "issue", "delivered"]),
    reason: z.enum(["closed", "absent", "traffic", "vehicle", "rejected"]).optional(),
  }),
});
export type Queued = z.infer<typeof row>;
export function readQueue(key: string): Queued[] {
  try {
    const saved = sessionStorage.getItem(key);
    return saved ? z.array(row).parse(JSON.parse(saved)) : [];
  } catch {
    return [];
  }
}

export function saveQueue(key: string, items: Queued[]) {
  try {
    if (items.length) sessionStorage.setItem(key, JSON.stringify(items));
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function syncCheck(board: Board, user: string, item: Queued) {
  const t = board.trips.find((t) => tripId(t) === item.tripId && t.vehicleId === item.vehicleId);
  if (!t || !board.editable || t.assignment !== item.assignment || t.driverId !== user) return "changed";
  if (t.events?.some((e) => e.id === item.event.id)) return "sent";
  const order = board.orders.find((o) => o.id === item.event.orderId);
  if (!order || order.delivered || order.canceled || !t.started || t.finished || !t.stops.includes(order.id))
    return "changed";
  return "ready";
}

export function lastDriverStatus(t: Trip, o: Order, queue: Queued[]) {
  return queue.findLast((i) => i.assignment === t.assignment && i.event.orderId === o.id)?.event ?? eventFor(t, o.id);
}
