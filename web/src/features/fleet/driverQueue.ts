import { useEffect, useMemo, useSyncExternalStore } from "react";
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

// Сохраняем только идентификаторы и отметки, без адресов и геопозиции.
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
const savedRow = z.object({ sequence: z.int().nonnegative(), item: row });
const change = "ff-driver-queue";
const temporary = new Map<string, string>();
const prefix = (user: string) => `ff-driver:2:${user}:`;
export const queueKey = (user: string, space: string, day: string) => `${prefix(user)}${space}:${day}:`;

function subscribe(refresh: () => void) {
  const updated = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith("ff-driver:")) refresh();
  };
  window.addEventListener(change, refresh);
  window.addEventListener("storage", updated);
  window.addEventListener("pageshow", refresh);
  return () => {
    window.removeEventListener(change, refresh);
    window.removeEventListener("storage", updated);
    window.removeEventListener("pageshow", refresh);
  };
}

// Каждая отметка хранится отдельно. Подтверждение из другой вкладки не затрёт новые записи.
function snapshot(key: string) {
  const entries = new Map<string, string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (name?.startsWith(key)) entries.set(name, localStorage.getItem(name) ?? "");
    }
  } catch {
    // В приватном режиме доступ к хранилищу может быть запрещён.
  }
  for (const [name, value] of temporary) if (name.startsWith(key)) entries.set(name, value);
  return JSON.stringify([...entries]);
}

function decode(raw: string) {
  const entries: [string, string][] = JSON.parse(raw);
  return entries
    .flatMap(([key, value]) => {
      try {
        const saved = savedRow.parse(JSON.parse(value));
        if (key.endsWith(`:${saved.item.event.id}`)) return [{ key, ...saved }];
      } catch {
        // Повреждение одной записи не блокирует чтение остальных.
      }
      return [];
    })
    .sort((a, b) => a.sequence - b.sequence || a.key.localeCompare(b.key));
}

export function readQueue(key: string) {
  return decode(snapshot(key)).map(({ item }) => item);
}

export function appendEvent(key: string, item: Queued) {
  const name = key + item.event.id;
  const entries = decode(snapshot(key));
  if (entries.some((e) => e.key === name)) return;
  const sequence = (entries.at(-1)?.sequence ?? 0) + 1;
  const value = JSON.stringify(savedRow.parse({ sequence, item }));
  try {
    localStorage.setItem(name, value);
  } catch {
    temporary.set(name, value);
  }
  window.dispatchEvent(new Event(change));
}

export function removeEvent(key: string, id: string) {
  const name = key + id;
  if (!temporary.delete(name)) localStorage.removeItem(name);
  window.dispatchEvent(new Event(change));
}

function migrate(user: string) {
  const old = `ff-driver:1:${user}:`;
  try {
    for (const name of Object.keys(sessionStorage)) {
      if (!name.startsWith(old)) continue;
      const items = z.array(row).safeParse(JSON.parse(sessionStorage.getItem(name) ?? "[]"));
      if (!items.success) continue;
      const key = `${prefix(user)}${name.slice(old.length)}:`;
      for (const item of items.data) appendEvent(key, item);
      sessionStorage.removeItem(name);
    }
  } catch {
    // Новым записям sessionStorage не нужен.
  }
}

function useEntries(user: string | undefined, key: string) {
  useEffect(() => {
    if (user) migrate(user);
  }, [user]);
  const raw = useSyncExternalStore(subscribe, () => (user ? snapshot(key) : "[]"));
  return useMemo(() => decode(raw), [raw]);
}

export function useDriverQueue(user: string, key: string) {
  const entries = useEntries(user, key);
  return { queue: entries.map(({ item }) => item), temporary: entries.some(({ key }) => temporary.has(key)) };
}

export function useQueuedShifts(user: string | undefined) {
  const entries = useEntries(user, prefix(user ?? ""));
  return useMemo(() => {
    const shifts = new Map<string, { space: string; day: string; count: number }>();
    for (const { key } of entries) {
      const [, , , space, day] = key.split(":");
      if (!space || !day || !z.uuid().safeParse(space).success || !z.iso.date().safeParse(day).success) continue;
      const id = space + day;
      shifts.set(id, { space, day, count: (shifts.get(id)?.count ?? 0) + 1 });
    }
    return [...shifts.values()].sort((a, b) => a.day.localeCompare(b.day));
  }, [entries]);
}

export function syncCheck(board: Board, user: string, item: Queued) {
  const t = board.trips.find((t) => tripId(t) === item.tripId && t.vehicleId === item.vehicleId);
  if (!t || !board.editable || t.assignment !== item.assignment || t.driverId !== user) return "changed";
  const { event } = item;
  const sent = t.events?.find((e) => e.id === event.id);
  if (sent)
    return sent.kind === event.kind &&
      sent.orderId === event.orderId &&
      sent.reason === event.reason &&
      Date.parse(sent.at) === Date.parse(event.at) &&
      (!sent.driverId || sent.driverId === user)
      ? "sent"
      : "changed";
  const order = board.orders.find((o) => o.id === item.event.orderId);
  if (!order || order.delivered || order.canceled || !t.started || t.finished || !t.stops.includes(order.id))
    return "changed";
  return "ready";
}

export function lastDriverStatus(t: Trip, o: Order, queue: Queued[]) {
  return (
    queue.findLast(
      (i) =>
        i.tripId === tripId(t) &&
        i.vehicleId === t.vehicleId &&
        i.assignment === t.assignment &&
        i.event.orderId === o.id,
    )?.event ?? eventFor(t, o.id)
  );
}
