import { describe, expect, it } from "vitest";
import { impact, travel, withoutStop } from "./compareStops";
import type { Itinerary } from "./itinerary";
import { emptyRates, emptyWindow } from "./journey";

const trip: Itinerary = {
  fields: {
    grossT: "3",
    heightM: "2",
    widthM: "2",
    lengthM: "3",
    axleLoadT: "",
    ecoClass: "5",
    payloadT: "",
    hazmat: "",
  },
  points: [
    [37, 55],
    [37.2, 55.1],
    [37.5, 55.6],
    [37, 55],
  ],
  passes: ["ttk:day", "sk:night"],
  departure: "2026-12-20T07:00:00.000Z",
  windows: Array(4).fill(emptyWindow),
};
const stop = { open: 0, close: Infinity, service: 0 };
const base = {
  km: 50,
  drive: 1200,
  legs: [600, 600],
  unknown: false,
  conflict: false,
  unconfirmed: false,
  toll: false,
};
const alternative = { ...base, km: 30, drive: 900, legs: undefined };
describe("Влияние отдельной остановки", () => {
  it("сохраняет порядок и параметры, не удаляет финиш кольцевого маршрута", () => {
    const body = withoutStop(trip, 1);
    expect(body.points).toEqual([
      { lon: 37, lat: 55 },
      { lon: 37.5, lat: 55.6 },
      { lon: 37, lat: 55 },
    ]);
    expect(body.vehicle.grossT).toBe(3);
    expect(body.passes).toEqual([
      { zone: "ttk", kind: "day" },
      { zone: "sk", kind: "night" },
    ]);
    expect(body.depart).toBe(trip.departure);
    expect(body.alternates).toBe(0);
    for (const index of [0, 3, -1, 1.2, NaN]) expect(() => withoutStop(trip, index)).toThrow();
    expect(trip.points.length).toBe(4);
  });
  it("учитывает ожидание после исключения остановки и сохраняет обслуживание на финише", () => {
    const stops = [stop, { ...stop, service: 900 }, { open: 1800, close: 1850, service: 180 }];
    const changed = impact(base, alternative, stops, 1, {
      consumption: "25",
      price: "60",
      perKm: "2",
      fixed: "400",
      perHour: "600",
    });
    expect(changed.before.late).toBe(1);
    expect(changed.after.late).toBe(0);
    expect(changed.change).toEqual({ km: -20, drive: -300, elapsed: -300, amount: -390 });
    expect(changed.after.elapsed).toBe(1980);
  });
  it("отделяет более долгий объезд от экономии, не выдаёт пустые ставки за нулевую стоимость", () => {
    const data = impact(base, { ...alternative, km: 60, drive: 1300 }, [stop, stop, stop], 1, emptyRates);
    expect(data.change).toEqual({ km: 10, drive: 100, elapsed: 100, amount: undefined });
    expect(
      impact(base, alternative, [stop, stop, stop], 1, { ...emptyRates, consumption: "20" }).change.amount,
    ).toBeUndefined();
    expect(
      impact({ ...base, legs: undefined }, alternative, [stop, stop, stop], 1, { ...emptyRates, perHour: "600" }).change
        .elapsed,
    ).toBeUndefined();
  });
  it("не сравнивает недоступные маршруты и отмечает запреты", () => {
    const response = {
      routes: [{ timeS: 10, lengthKm: 5, coordinates: [], crossedZones: ["ttk"] }],
      blocked: [],
      zones: [{ zone: "ttk" as const, forbidden: true, unconfirmed: false, rules: [] }],
      avoided: [],
      avoidedZones: [],
    };
    expect(travel(response)?.conflict).toBe(true);
    expect(travel({ ...response, routes: [] })).toBeUndefined();
    expect(travel({ ...response, blocked: [{ index: 0, zone: "sk" }] })).toBeUndefined();
  });
});
