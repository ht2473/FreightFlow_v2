import { describe, expect, it } from "vitest";
import type { Schemas } from "@/shared/api/client";
import { districtName, formatSort, parseSort, sortRows } from "./search";

const row = (name: string, over: Partial<Schemas["TerritoryRow"]>) =>
  ({
    id: name,
    kind: "district",
    name,
    areaKm2: 10,
    facilities: 0,
    buildingAreaM2: 0,
    poi: 0,
    worksActive: 0,
    ...over,
  }) as Schemas["TerritoryRow"];

describe("список территорий", () => {
  const rows = [
    row("Нижегородский", { population: 90000, facilities: 40 }),
    row("Арбат", { population: 37000, facilities: 1, shortName: "Арб" }),
    row("Внуково", { facilities: 12 }),
  ];

  it("сортировка по показателю; без значения — в конце при любом порядке", () => {
    expect(sortRows(rows, "", parseSort("-population")).map((r) => r.name)).toEqual([
      "Нижегородский",
      "Арбат",
      "Внуково",
    ]);
    expect(sortRows(rows, "", parseSort("population")).map((r) => r.name)).toEqual([
      "Арбат",
      "Нижегородский",
      "Внуково",
    ]);
    expect(sortRows(rows, "", parseSort("name")).map((r) => r.name)).toEqual(["Арбат", "Внуково", "Нижегородский"]);
  });

  it("подстрока названия; сортировка по умолчанию и неизвестное поле", () => {
    expect(sortRows(rows, "ниже", parseSort(undefined)).map((r) => r.name)).toEqual(["Нижегородский"]);
    expect(parseSort("-bogus")).toEqual({ id: "facilities", desc: true });
    expect(formatSort({ id: "facilities", desc: true })).toBeUndefined();
    expect(formatSort({ id: "density", desc: false })).toBe("density");
  });
});

it("тип территории не меняет порядок отображаемых названий", () => {
  const names = ["район Внуково", "Бутырский район", "район Арбат"];
  expect(
    sortRows(
      names.map((name) => row(name, {})),
      "",
      parseSort("name"),
    ).map((r) => districtName(r.name)),
  ).toEqual(["Арбат", "Бутырский", "Внуково"]);
  expect(districtName("Микрорайон Северный")).toBe("Микрорайон Северный");
});

it("находит район по округу и названию без точного совпадения ё и дефиса", () => {
  const entries = [row("Тёплый Стан", { parentName: "ЮЗАО" }), row("Орехово-Борисово Южное", { parentName: "ЮАО" })];
  for (const q of ["ТЕПЛЫЙ", " юзао ", "Орехово Борисово", "орехово–борисово"]) {
    expect(sortRows(entries, q, parseSort(undefined))).toHaveLength(1);
  }
  expect(parseSort("constructor")).toEqual(parseSort(undefined));
});

it("при сортировке обеспеченности неизвестная площадь всегда идёт после нулевой", () => {
  const list = [
    row("Нет оценки", { population: 1000, warehouses: 1, estimatedWarehouses: 0 }),
    row("Нет складов", { population: 2000, warehouses: 0, estimatedWarehouses: 0 }),
    row("Склад", { population: 500, warehouses: 1, estimatedWarehouses: 1, warehouseFloorM2: 250 }),
  ];
  expect(sortRows(list, undefined, parseSort("storagePerThousand")).map((r) => r.name)).toEqual([
    "Нет складов",
    "Склад",
    "Нет оценки",
  ]);
  expect(sortRows(list, undefined, parseSort("-storagePerThousand")).map((r) => r.name)).toEqual([
    "Склад",
    "Нет складов",
    "Нет оценки",
  ]);
});
