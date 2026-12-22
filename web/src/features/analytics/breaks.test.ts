import { expect, it } from "vitest";
import { breaks } from "./breaks";

it("легенда не содержит пустого диапазона ниже минимума", () => {
  expect(breaks([63])).toEqual([]);
  expect(breaks([63, 63, 63])).toEqual([]);
  expect(breaks([2, 3])).toEqual([3]);
  expect(breaks([0, 0, 0, 0, 0, 0, 0, 0, 0, 8])).toEqual([8]);
  expect(breaks([1, 2, 3, 4, 5])).toEqual([2, 3, 4, 5]);
  expect(breaks([NaN, Infinity])).toEqual([]);
});
