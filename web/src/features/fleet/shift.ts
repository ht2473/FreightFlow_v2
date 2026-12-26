import type { Schemas } from "@/shared/api/client";
import { moscowISO } from "../network/journey";
import { type Board, cargo, deviation, type Order, type Profile, type Trip, type Vehicle } from "./dispatch";

export const orderFilters = [
  { id: "all", label: "Все заказы" },
  { id: "free", label: "Без машины" },
  { id: "active", label: "Ожидают доставки" },
  { id: "soon", label: "Срок в ближайший час" },
  { id: "late", label: "Просрочены" },
  { id: "done", label: "Доставлены" },
  { id: "delayed", label: "Доставлены с опозданием" },
  { id: "canceled", label: "Отменены" },
];
export const tripFilters = [
  { id: "all", label: "Все рейсы" },
  { id: "planned", label: "До выезда" },
  { id: "started", label: "В пути" },
  { id: "finished", label: "Завершены" },
];

export function shiftSummary(board: Board, day: string, asOf: string) {
  const assigned = new Map(board.trips.flatMap((t) => t.stops.map((id) => [id, t] as const)));
  const active = board.orders.filter((o) => !o.canceled);
  const completed = active.filter((o) => o.delivered);
  const pending = active.filter((o) => !o.delivered).sort((a, b) => a.due.localeCompare(b.due));
  const minute = Math.floor(Date.parse(asOf) / 60000);
  const remaining = (o: Order) => Date.parse(moscowISO(`${day}T${o.due}`)) / 60000 - minute;
  const orders = {
    all: board.orders,
    free: pending.filter((o) => !assigned.has(o.id)),
    active: pending,
    soon: pending.filter((o) => remaining(o) >= 0 && remaining(o) <= 60),
    late: pending.filter((o) => remaining(o) < 0),
    done: completed,
    delayed: completed.filter((o) => o.delivered && deviation(o.delivered, day, o.due) > 0),
    canceled: board.orders.filter((o) => o.canceled),
  };
  const trips = {
    all: board.trips,
    planned: board.trips.filter((t) => !t.started),
    started: board.trips.filter((t) => t.started && !t.finished),
    finished: board.trips.filter((t) => t.finished),
  };
  return {
    active,
    completed,
    assigned,
    orders,
    trips,
    available: board.vehicles.filter((v) => !v.offline && !board.trips.some((t) => t.vehicleId === v.id)),
  };
}

export type Summary = ReturnType<typeof shiftSummary>;

export function readiness(board: Board, vehicle: Vehicle, trip: Trip, day: string, asOf: string, profile?: Profile) {
  const orders = trip.stops.flatMap((id) => board.orders.find((o) => o.id === id) ?? []);
  const load = cargo(orders);
  const dispatcher = board.members.find((m) => m.id === trip.dispatcher);
  const errors: string[] = [];
  const warnings: string[] = [];
  const plan = moscowISO(`${day}T${board.departure}`);
  if (!board.depot || !plan) errors.push("Укажите склад и время выезда в параметрах смены.");
  if (vehicle.offline) errors.push("Машина выведена из работы. Назначьте другую.");
  if (trip.started) errors.push("Выезд уже зарегистрирован.");
  if (
    !orders.length ||
    orders.length !== trip.stops.length ||
    orders.length > 24 ||
    new Set(trip.stops).size !== orders.length ||
    orders.some((o) => o.canceled || o.delivered)
  )
    errors.push("Проверьте состав рейса и статусы заказов.");
  if (load.kg > vehicle.kg || (profile && load.kg > profile.payloadT * 1000))
    errors.push("Масса груза превышает грузоподъёмность.");
  if (load.liters > vehicle.liters) errors.push("Объём груза превышает вместимость.");
  if (!dispatcher) errors.push("Назначьте действующего диспетчера в карточке рейса.");
  if (!profile) warnings.push("Профиль машины недоступен. Проверьте габариты, ограничения и пропуска отдельно.");
  const due = orders.filter((o) => deviation(asOf, day, o.due) > 0);
  if (due.length)
    warnings.push(`Срок уже прошёл · ${due.map((o) => o.number).join(", ")}. Согласуйте новое время с получателями.`);
  if (orders.some((o, i) => (orders[i - 1]?.due ?? "") > o.due))
    warnings.push("Поздняя доставка стоит перед более срочной. Сверьте очерёдность с расписанием.");
  return { orders, load, dispatcher, errors, warnings, plan };
}

export function checkRoute(result: Schemas["RouteResult"], orders: Order[], day: string, departure: string) {
  const route = result.routes[0];
  const warnings: string[] = [];
  if (result.blocked.length || result.zones.some((z) => z.forbidden && route?.crossedZones?.includes(z.zone)))
    warnings.push("Есть ограничения на въезд. Проверьте зоны и укажите действующие пропуска в маршруте.");
  if (!route) warnings.push("Маршрут не найден. Проверьте точки и профиль машины.");
  else if (!route.crossedZones) warnings.push("Не удалось проверить все границы зон.");
  if (result.zones.some((z) => z.unconfirmed && route?.crossedZones?.includes(z.zone)))
    warnings.push("Часть правил на пути не подтверждена источником.");
  const times = route?.legTimesS ?? (route && orders.length === 1 ? [route.timeS] : []);
  if (route && times.length !== orders.length) warnings.push("Нет времени по участкам. Сроки не проверены.");
  let eta = Date.parse(departure);
  const stops =
    times.length === orders.length
      ? orders.map((o, i) => {
          eta += (times[i] ?? 0) * 1000;
          const at = new Date(eta).toISOString();
          return { order: o, at, late: eta > Date.parse(moscowISO(`${day}T${o.due}`)) };
        })
      : [];
  return { route, stops, warnings };
}
