import { describe, expect, it } from "vitest";
import { readTrip } from "../network/itinerary";
import { type Board, cargo, clock, deviation, itinerary, type Profile } from "./dispatch";

describe("Смена", () => {
  it("учитывает смену суток по Москве при выдаче", () => {
    expect(deviation("2026-03-01T21:15:00Z", "2026-03-01", "23:55")).toBe(20);
    expect(clock("2026-03-01T21:15:00Z", "2026-03-01")).toBe("02.03.2026 00:15");
  });
  it("передаёт в построение маршрута тип машины, адреса и сроки", () => {
    const point = { lon: 37.5, lat: 55.74, label: "Склад" };
    const vehicle = { id: "А", name: "Тест", profile: "van_35", kg: 1000, litres: 5000, offline: false };
    const profile: Profile = {
      name: "Фургон",
      code: "van_35",
      heightM: 3,
      widthM: 2,
      lengthM: 6,
      payloadT: 1.5,
      grossT: 3.5,
      axleLoadT: 2,
      ecoClass: 5,
      hazmat: false,
    };
    const day: Board = {
      members: [],
      trips: [],
      orders: [],
      revision: 2,
      dates: [],
      depot: point,
      vehicles: [vehicle],
      departure: "09:00",
      editable: true,
    };
    const order = {
      id: "1",
      number: "Доставка",
      point: { ...point, lon: 37.65 },
      kg: 520,
      litres: 650,
      due: "10:30",
      cancelled: false,
    };
    const url = itinerary("2026-03-01", day, vehicle, profile, [order]);
    const trip = readTrip(url.split("=")[1]);
    expect(trip?.fields.payloadT).toBe("1");
    expect(trip?.points).toEqual([
      [37.5, 55.74],
      [37.65, 55.74],
    ]);
    expect(trip?.windows[1]?.to).toBe("2026-03-01T10:30");
    expect(cargo([order, { ...order, id: "2" }])).toEqual({ kg: 1040, litres: 1300 });
  });
});
