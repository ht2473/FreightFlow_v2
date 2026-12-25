import { expect, it } from "vitest";
import { historyMap, populationHistory } from "./history";

const area = {
  id: "a",
  name: "Место",
  residentsByYear: [
    { year: 2021, value: 0 },
    { year: 2022, value: 100 },
    { year: 2024, value: 80 },
  ],
};
it("сравнивает заданные годы без интерполяции и деления на ноль", () => {
  expect(populationHistory([area], 2022, 2024, "percent")[0]?.value).toBe(-20);
  expect(populationHistory([area], 2021, 2024, "percent")).toEqual([]);
  expect(populationHistory([area], 2023, 2024, "change")).toEqual([]);
  expect(populationHistory([area], 2021, 2024, "change")[0]?.value).toBe(80);
  expect(populationHistory([area], 2023, 2024, "total")[0]?.value).toBe(80);
});
it("оставляет без заливки территории без наблюдений, не меняет кеш границ", () => {
  const feature = {
    type: "Feature" as const,
    geometry: { type: "Point" as const, coordinates: [0, 0] },
    properties: { entity: "a", value: 900 },
  };
  const map = historyMap(
    { type: "FeatureCollection", features: [feature, { ...feature, properties: { entity: "b", value: 500 } }] },
    populationHistory([area], 2022, 2024, "change"),
  );
  expect(map.features).toHaveLength(1);
  expect(map.features[0]?.properties?.value).toBe(-20);
  expect(feature.properties.value).toBe(900);
});
