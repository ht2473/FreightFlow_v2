import { describe, expect, it } from "vitest";
import { cost, emptyRates } from "./journey";
import { emptyQuote, parseQuote, profit } from "./profit";

describe("Рентабельность рейса", () => {
  it("считает расходы, маржу и себестоимость по разным базам", () => {
    const q = parseQuote({ revenue: "2000", commission: "10", extra: "100", margin: "20" });
    const estimate = cost(
      { ...emptyRates, consumption: "10", price: "50", perHour: "200", perKm: "1" },
      100,
      7200,
      "100",
    );
    if (!q || !estimate) throw Error();
    expect(profit(estimate.total, 100, 7200, q)).toMatchObject({
      commission: 200,
      spent: 1400,
      earned: 600,
      margin: 30,
      perKm: 6,
      perHour: 300,
      minimum: 1333.34,
      target: 1714.29,
      difference: 285.71,
    });
    expect(profit(estimate.total, 100, 7200, q)?.returnOnCost).toBeCloseTo(42.86);
  });
  it("не делит на ноль и показывает убыток", () => {
    const q = parseQuote({ ...emptyQuote, revenue: "0", extra: "100,25" });
    if (!q) throw Error();
    expect(profit(0, 0, 0, q)).toMatchObject({
      earned: -100.25,
      margin: null,
      perKm: null,
      perHour: null,
      returnOnCost: -100,
    });
  });
  it("отсекает невозможную цену и неверный ввод", () => {
    expect(parseQuote(emptyQuote)).toBeNull();
    expect(parseQuote({ ...emptyQuote, revenue: "1.239" })).toBeNull();
    expect(parseQuote({ ...emptyQuote, revenue: "-2" })).toBeNull();
    expect(parseQuote({ ...emptyQuote, revenue: "100", commission: "20", margin: "80" })).toBeNull();
    expect(profit(1e17, 10, 3600, { revenue: 1, extra: 0, commission: 1, margin: 1 })).toBeNull();
  });
});
