import { describe, expect, it } from "vitest";
import { routeGeoJSON, routeGPX, selectRoute } from "./exportRoute";
import { type Itinerary, readTrip, tripLink } from "./itinerary";
import {
  asVehicle,
  cost,
  emptyRates,
  emptyWindow,
  moscowInput,
  moscowISO,
  optimize,
  parseWindows,
  type Stop,
  timetable,
} from "./journey";

const fields = {
  grossT: "3,5",
  payloadT: "1,5",
  axleLoadT: "2",
  heightM: "2,8",
  widthM: "2,1",
  lengthM: "6",
  ecoClass: "5",
  hazmat: "",
};
const departure = "2026-12-22T21:15:00.000Z";
const stop: Stop = { open: 0, close: Infinity, service: 0 };

describe("План рейса", () => {
  it("принимает массу с запятой и проверяет физические границы", () => {
    expect(asVehicle(fields)?.grossT).toBe(3.5);
    for (const patch of [
      { grossT: "" },
      { grossT: "0.1" },
      { payloadT: "5" },
      { heightM: "—" },
      { ecoClass: "1,4" },
      { axleLoadT: "-5" },
      { lengthM: "31" },
    ])
      expect(asVehicle({ ...fields, ...patch })).toBeNull();
  });
  it("использует московскую дату даже при смене дня", () => {
    expect(moscowInput(departure)).toBe("2026-12-23T00:15");
    expect(moscowISO("2026-12-23T00:15")).toBe(departure);
    expect(moscowISO("2026-02-29T00:15")).toBe("");
  });
  it("отдельно считает ожидание, обслуживание и опоздание", () => {
    const stops = parseWindows(
      [
        emptyWindow,
        { from: "2026-12-23T01:15", to: "2026-12-23T01:15", service: "15" },
        { ...emptyWindow, to: "2026-12-23T01:30" },
      ],
      departure,
    );
    expect(timetable([120, 600], stops ?? [])).toEqual({
      elapsed: 5100,
      late: 1,
      rows: [
        { arrival: 120, wait: 3480, late: 0, service: 900, end: 4500 },
        { arrival: 5100, wait: 0, late: 600, service: 0, end: 5100 },
      ],
    });
    expect(timetable([60], stops ?? [])).toBeNull();
    expect(parseWindows([{ from: "2026-12-23T01:15", to: "2026-12-23T00:15", service: "" }], departure)).toBeNull();
    expect(parseWindows([{ ...emptyWindow, service: "-1" }], departure)).toBeNull();
  });
  it("расход, стоимость топлива, работа, пробег, проезд и постоянные затраты", () => {
    expect(
      cost({ consumption: "25,5", price: "60", perHour: "500", perKm: "2", fixed: "400" }, 200, 5400, "123,50"),
    ).toEqual({ litres: 51, fuel: 3060, wear: 400, time: 750, fixed: 400, fees: 123.5, total: 4733.5 });
    expect(cost(emptyRates, 0, 0, "-1")).toBeNull();
    expect(cost({ ...emptyRates, price: "abc" }, 10, 600, "")).toBeNull();
  });
  it("возвращает только выбранный вариант в файлы и показывает его первым на карте", () => {
    const routes = [
      { timeS: 10, lengthKm: 1, coordinates: [[37, 55]] },
      { timeS: 20, lengthKm: 2, coordinates: [[38, 56]] },
    ];
    const input = { routes, blocked: [], zones: [], avoided: [], avoidedZones: [] };
    const map = selectRoute(input, 1, true);
    expect(map.routes).toEqual(routes.slice().reverse());
    const output = selectRoute(map, 0, false);
    expect(JSON.parse(routeGeoJSON(output)).features).toHaveLength(1);
    expect(routeGPX(output)).toContain('lon="38.000000"');
    expect(routeGPX(output)).not.toContain('lon="37.000000"');
  });
  it("восстанавливает маршрут на 25 точек из подборки без названий и тарифов", () => {
    const plan: Itinerary = {
      points: Array.from({ length: 25 }, (_, i) => [37.62345678901234 + i / 100, 55.76543219876543]),
      windows: [
        emptyWindow,
        ...Array.from({ length: 24 }, () => ({ from: "2026-12-23T01:15", to: "2026-12-23T20:00", service: "15" })),
      ],
      departure,
      fields,
      passes: ["sk:day"],
    };
    const href = tripLink(plan);
    expect(href.length).toBeLessThan(8192);
    expect(readTrip(href.split("=")[1])).toEqual(plan);
    expect(readTrip("oops")).toBeNull();
  });
});

describe("Подбор порядка доставки", () => {
  const matrix = [
    [0, 1, 7, 10],
    [4, 0, 2, 2],
    [5, 1, 0, 3],
    [8, 7, 9, 0],
  ].map((row) => row.map((timeS) => ({ timeS })));
  it("фиксирует начало и конец, учитывает дедлайн и ожидание", () => {
    const answer = optimize(matrix, [stop, { ...stop, open: 12 }, { ...stop, close: 7, service: 2 }, stop]);
    expect(answer).toEqual({ order: [0, 2, 1, 3], exact: true, before: Infinity, after: 14 });
    expect(optimize(matrix, [stop, { ...stop, close: 0 }, stop, stop])).toBeNull();
  });
  it("не считает недоступные и отсутствующие участки нулевыми", () => {
    expect(optimize([[], [], []], [stop, stop, stop])).toBeNull();
    expect(optimize([[{}, { timeS: 0 }], [{}, {}, { timeS: 4 }], []], [stop, stop, stop])?.after).toBe(4);
  });
  it("на 25 точках не ухудшает доступный порядок и не теряет остановки", () => {
    const stops = Array<Stop>(25).fill(stop);
    const answer = optimize(
      stops.map((_, i) => stops.map((_, j) => ({ timeS: Math.abs(i - j) }))),
      stops,
    );
    expect(answer?.order).toEqual(stops.map((_, i) => i));
    expect(answer?.exact).toBe(false);
    expect(answer?.after).toBe(24);
  });
  it("совпадает с полным перебором для направленных матриц", () => {
    function permutations(xs: number[]): number[][] {
      return xs.length === 0
        ? [[]]
        : xs.flatMap((x) => permutations(xs.filter((y) => x !== y)).map((ys) => [x, ...ys]));
    }
    const orders = permutations([1, 2, 3, 4, 5]).map((xs) => [0, ...xs, 6]);
    for (let k = 1; k < 16; k++) {
      const stops = Array.from({ length: 7 }, (_, i) => ({
        ...stop,
        open: (i * k) % 20,
        close: i === 3 ? 23 : Infinity,
        service: i % 2,
      }));
      const rows = stops.map((_, i) => stops.map((_, j) => ({ timeS: (i * 17 + j * 13 + i * j * k) % 31 })));
      function total(order: number[]) {
        const legs = order.slice(1).map((j, i) => rows[order[i] ?? 0]?.[j]?.timeS ?? Infinity);
        const t = timetable(
          legs,
          order.map((i) => stops[i] ?? stop),
        );
        return t && !t.late ? t.elapsed : Infinity;
      }
      const answer = optimize(rows, stops);
      expect(answer?.after ?? Infinity).toBe(Math.min(...orders.map(total)));
      if (answer) expect(total(answer.order)).toBe(answer.after);
    }
  });
});
