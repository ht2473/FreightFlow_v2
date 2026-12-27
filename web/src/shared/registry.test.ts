import { expect, it } from "vitest";
import { compareDays, concerns, type Observation } from "./registry";

const a: Observation = {
  id: "a",
  name: "Склад",
  address: "Москва",
  area: 40,
  floors: 80,
  district: null,
  levels: 2,
  source: "osm",
  type: "warehouse",
  status: "active",
  confidence: 0.6,
  lon: 37.5,
  lat: 55.7,
};
it("различает совпадение названий и близость зданий", () => {
  const b = { ...a, id: "b", lat: 55.7001 };
  expect(concerns([a, b]).map((r) => r.matches)).toEqual([["b"], ["a"]]);
  expect(concerns([a, { ...b, lat: 55.8 }])).toEqual([]);
  expect(concerns([a, { ...b, type: "terminal" }])).toEqual([]);
});
it("различает изменение площади, появление и выбытие", () => {
  expect(
    compareDays(
      [a, { ...a, id: "b" }],
      [
        { ...a, area: 42 },
        { ...a, id: "c" },
      ],
    ).map((v) => v.note),
  ).toEqual(["Площадь застройки, м²", "Добавлен", "Выбыл из активных"]);
});
