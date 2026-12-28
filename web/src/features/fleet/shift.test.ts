import { describe, expect, it } from "vitest";
import type { Board, Order, Trip } from "./dispatch";
import { checkRoute, readiness, shiftSummary } from "./shift";

const day = "2026-03-01";
const now = `${day}T06:00:00Z`;
const depot = { label: "Склад", lon: 37.5, lat: 55.74 };
const vehicle = { id: "1", name: "Фургон", kg: 1000, liters: 5000, offline: false, profile: "van_35" };
const order: Order = { id: "А", number: "1", kg: 300, liters: 800, due: "09:30", point: depot, canceled: false };
const trip: Trip = { vehicleId: vehicle.id, dispatcher: "d", stops: [order.id] };
const board: Board = {
  departure: "09:00",
  revision: 1,
  editable: true,
  members: [{ name: "Диспетчер", id: "d" }],
  dates: [day],
  depot,
  orders: [order],
  trips: [trip],
  vehicles: [vehicle],
};

describe("Сводка диспетчера", () => {
  it("не считает вовремя начатую разгрузку просроченной доставкой", () => {
    const at = `${day}T06:35:00Z`;
    const current: Trip = {
      ...trip,
      events: [
        { kind: "arrived", orderId: order.id, id: "x", at: now },
        { kind: "unloading", orderId: order.id, id: "y", at },
      ],
    };
    expect(shiftSummary({ ...board, trips: [current] }, day, at).orders.late).toHaveLength(0);
    expect(
      shiftSummary({ ...board, trips: [current], orders: [{ ...order, delivered: at }] }, day, at).orders.delayed,
    ).toHaveLength(0);
  });
  it("разделяет отмены, опоздания и просроченные заказы", () => {
    const s = shiftSummary(
      {
        ...board,
        orders: [
          order,
          { ...order, id: "Б", due: "08:50" },
          { ...order, id: "В", due: "08:30", canceled: true },
          { ...order, id: "Г", due: "08:55", delivered: now },
          { ...order, id: "Д", due: "10:00" },
          { ...order, id: "Е", due: "10:01" },
        ],
      },
      day,
      now,
    );
    expect(s.active).toHaveLength(5);
    expect(s.orders.free.map((o) => o.id)).toEqual(["Б", "Д", "Е"]);
    expect(s.orders.soon.map((o) => o.id)).toEqual(["А", "Д"]);
    expect(s.orders.late.map((o) => o.id)).toEqual(["Б"]);
    expect(s.orders.delayed.map((o) => o.id)).toEqual(["Г"]);
    expect(s.available).toHaveLength(0);
    expect(s.trips.planned).toEqual([trip]);
  });
  it("учитывает смену суток и точность до минуты", () => {
    const s = shiftSummary({ ...board, orders: [{ ...order, due: "23:59" }] }, day, `${day}T21:00:00Z`);
    expect(s.orders.late).toHaveLength(1);
    expect(shiftSummary(board, day, `${day}T06:30:59Z`).orders.late).toHaveLength(0);
  });
});

describe("Перед выездом", () => {
  it("допускает водителя без прав диспетчера и проверяет отзыв доступа", () => {
    const assigned = { ...trip, driverId: "driver" };
    const drivers = [{ id: "driver", name: "Водитель" }];
    expect(readiness({ ...board, drivers }, vehicle, assigned, day, now).errors).toEqual([]);
    expect(
      readiness({ ...board, drivers }, vehicle, { ...assigned, dispatcher: "driver" }, day, now).errors,
    ).toHaveLength(1);
    expect(readiness({ ...board, drivers: [] }, vehicle, assigned, day, now).errors).toHaveLength(1);
  });
  it("запрещает повторный выезд по той же машине или водителю до завершения рейса", () => {
    const active = { ...trip, id: "1", started: now, driverId: "d" };
    const pending = { ...trip, id: "2", driverId: "d" };
    const next = { ...board, trips: [active, pending] };
    expect(readiness(next, vehicle, pending, day, now).errors).toHaveLength(2);
    expect(
      readiness({ ...next, trips: [{ ...active, finished: now }, pending] }, vehicle, pending, day, now).errors,
    ).toEqual([]);
  });
  it("отдельно проверяет вес, объём, диспетчера и доступность машины", () => {
    expect(readiness(board, vehicle, trip, day, now).errors).toEqual([]);
    const r = readiness({ ...board, members: [] }, { ...vehicle, kg: 200, liters: 750, offline: true }, trip, day, now);
    expect(r.errors).toHaveLength(4);
  });
  it("не пропускает повторы и отсутствующие заказы", () => {
    expect(readiness(board, vehicle, { ...trip, stops: ["А", "А"] }, day, now).errors).toHaveLength(1);
    expect(readiness(board, vehicle, { ...trip, stops: ["А", "Б"] }, day, now).errors).toHaveLength(1);
  });
  it("проверяет все участки пути и предупреждает о пересечении закрытой зоны", () => {
    const result = {
      routes: [{ timeS: 2700, legTimesS: [1200, 1500], lengthKm: 20, coordinates: [], crossedZones: ["mkad"] }],
      zones: [],
      blocked: [],
      avoided: [],
      avoidedZones: [],
    };
    const r = checkRoute(
      { ...result, zones: [{ zone: "mkad", forbidden: true, unconfirmed: false, rules: [] }] },
      [order, { ...order, id: "Б" }],
      day,
      now,
    );
    expect(r.warnings).toHaveLength(1);
    expect(r.stops.map((x) => x.late)).toEqual([false, true]);
    expect(r.stops[1]?.at).toBe(`${day}T06:45:00.000Z`);
    expect(checkRoute(result, [order], day, now).stops).toHaveLength(0);
    expect(checkRoute({ ...result, routes: [] }, [order], day, now).warnings).toHaveLength(1);
  });
});
