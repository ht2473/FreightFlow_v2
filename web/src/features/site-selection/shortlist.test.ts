import { expect, it } from "vitest";
import { preferred, shortlist } from "./shortlist";

const cells = [
  { h3: "a", score: 0.92, values: [0, 1, null] },
  { h3: "b", score: 0.82, values: [2, 1, 1] },
];
it("применяет ограничения к готовому рейтингу, сохраняет нулевые значения", () => {
  expect(shortlist(cells, 0.82, true)).toEqual([cells[1]]);
  expect(shortlist(cells, 0.9, false)).toEqual([cells[0]]);
  expect(shortlist(cells, null, false)).toEqual(cells);
});
it("учитывает направление и не выделяет равные или несопоставимые значения", () => {
  expect(preferred(cells, 0, false)).toBe(0);
  expect(preferred(cells, 0, true)).toBe(2);
  expect(preferred(cells, 1, true)).toBeUndefined();
  expect(preferred(cells, 2, true)).toBeUndefined();
});
