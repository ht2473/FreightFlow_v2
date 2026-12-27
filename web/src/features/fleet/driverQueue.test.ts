import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { alertsFor, alternatives, departurePoint, type Work } from "./DispatchRoutes";
import type { Board, Order, Trip } from "./dispatch";
import {
  appendEvent,
  lastDriverStatus,
  queueKey,
  readQueue,
  removeEvent,
  syncCheck,
  useDriverQueue,
  useQueuedShifts,
} from "./driverQueue";

const day = "2026-12-28";
const vehicleId = crypto.randomUUID();
const assignment = crypto.randomUUID();
const orderId = crypto.randomUUID();
const tripId = `${vehicleId}/12/1`;
const at = `${day}T08:00:00.000Z`;
const item = {
  tripId,
  vehicleId,
  assignment,
  event: { kind: "arrived" as const, at, id: crypto.randomUUID(), orderId },
};
const order: Order = {
  id: orderId,
  point: { label: "А", lon: 37.62, lat: 55.74 },
  number: "42",
  kg: 1,
  liters: 1,
  canceled: false,
  due: "11:15",
};
const trip: Trip = {
  id: tripId,
  vehicleId,
  driverId: "user",
  dispatcher: "other",
  assignment,
  started: at,
  stops: [orderId],
};
const board: Board = {
  editable: true,
  orders: [order],
  trips: [trip],
  revision: 1,
  vehicles: [],
  dates: [day],
  departure: "11:00",
  members: [],
};

describe("Очередь водителя", () => {
  const space = crypto.randomUUID();
  const key = queueKey("user", space, day);
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });
  it("изолирует водителя, смену, пространство и рейс и исключает повтор", () => {
    appendEvent(key, item);
    appendEvent(key, item);
    expect(readQueue(queueKey("other", space, day))).toEqual([]);
    expect(readQueue(queueKey("user", crypto.randomUUID(), day))).toEqual([]);
    expect(readQueue(queueKey("user", space, "2026-12-29"))).toEqual([]);
    expect(readQueue(key)).toEqual([item]);
    expect(lastDriverStatus({ ...trip, id: "second" }, order, readQueue(key))).toBeUndefined();
    expect(syncCheck(board, "user", item)).toBe("ready");
    expect(syncCheck({ ...board, trips: [{ ...trip, events: [item.event] }] }, "user", item)).toBe("sent");
    expect(
      syncCheck({ ...board, trips: [{ ...trip, events: [{ ...item.event, kind: "delivered" }] }] }, "user", item),
    ).toBe("changed");
  });
  it("не теряет новую запись при одновременном подтверждении старой в соседней вкладке", () => {
    const second = { ...item, event: { ...item.event, id: crypto.randomUUID(), kind: "unloading" as const } };
    localStorage.setItem(`${key}corrupt`, "{not-json");
    appendEvent(key, item);
    appendEvent(key, second);
    expect(readQueue(key)).toEqual([item, second]);
    removeEvent(key, item.event.id);
    removeEvent(key, item.event.id);
    expect(readQueue(key)).toEqual([second]);
  });
  it("переносит прежнюю очередь и показывает только смены вошедшего водителя", () => {
    sessionStorage.setItem(`ff-driver:1:user:${space}:${day}`, JSON.stringify([item]));
    appendEvent(queueKey("other", space, "2026-12-29"), item);
    const shifts = renderHook(() => useQueuedShifts("user"));
    expect(shifts.result.current).toEqual([{ space, day, count: 1 }]);
    expect(readQueue(key)).toEqual([item]);
    expect(sessionStorage.length).toBe(0);
    act(() => removeEvent(key, item.event.id));
    expect(shifts.result.current).toEqual([]);
  });
  it("предупреждает об исчерпанной квоте и позволяет отправить отметку из памяти", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    const queue = renderHook(() => useDriverQueue("user", key));
    act(() => appendEvent(key, item));
    expect(queue.result.current).toEqual({ queue: [item], temporary: true });
    act(() => removeEvent(key, item.event.id));
    expect(queue.result.current).toEqual({ queue: [], temporary: false });
  });
  it("останавливается при отзыве прав, смене назначения или доставке диспетчером", () => {
    expect(syncCheck(board, "other", item)).toBe("changed");
    expect(syncCheck({ ...board, editable: false }, "user", item)).toBe("changed");
    expect(syncCheck(board, "user", { ...item, assignment: "replacement" })).toBe("changed");
    expect(syncCheck({ ...board, orders: [{ ...order, delivered: at }] }, "user", item)).toBe("changed");
  });
});
describe("Диспетчерский центр", () => {
  it("находит пересечение между вершинами и отдаёт предпочтение объезду", () => {
    const works: Work[] = [
      {
        id: "one",
        title: "Перекрытие",
        closure: true,
        geometry: {
          type: "LineString",
          coordinates: [
            [37.61, 55.73],
            [37.61, 55.745],
          ],
        },
      },
    ];
    const result = alternatives(
      {
        routes: [
          {
            timeS: 500,
            lengthKm: 2,
            coordinates: [
              [37.6, 55.74],
              [37.62, 55.74],
            ],
            crossedZones: [],
          },
          {
            timeS: 960,
            lengthKm: 3,
            coordinates: [
              [37.6, 55.74],
              [37.61, 55.76],
              [37.62, 55.74],
            ],
            crossedZones: [],
          },
        ],
        avoided: [],
        avoidedZones: [],
        blocked: [],
        zones: [],
      },
      works,
      order,
      day,
      at,
    );
    expect(result.map((r) => [r.index, r.closures, r.late])).toEqual([
      [1, 0, 1],
      [0, 1, 0],
    ]);
  });
  it("показывает просроченные заказы, отбрасывает устаревшие точки", () => {
    const later = Date.parse(at) + 16 * 60000;
    expect(alertsFor(trip, [order], day, "11:00", new Date(later).toISOString())).toEqual(["42 · срок прошёл"]);
    expect(
      alertsFor(
        { ...trip, events: [item.event, { ...item.event, kind: "unloading", at: new Date(later).toISOString() }] },
        [order],
        day,
        "11:00",
        new Date(later).toISOString(),
      ),
    ).toEqual([]);
    expect(
      departurePoint({ ...trip, position: { lon: 37.6, lat: 55.72, at, accuracy: 10 } }, [order], later),
    ).toBeUndefined();
  });
});
