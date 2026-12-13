import { describe, expect, it } from "vitest";
import { lineLength, simpleRing } from "./AreaTool";

describe("Выбор на карте", () => {
  it("принимает простой вогнутый контур в обоих направлениях", () => {
    const shape: [number, number][] = [
      [1, 1],
      [4, 1],
      [3, 2],
      [4, 3],
      [1, 3],
    ];
    expect(simpleRing(shape)).toBe(true);
    expect(simpleRing(shape.reverse())).toBe(true);
  });
  it("отклоняет вырожденный контур, петлю и повторную вершину", () => {
    expect(
      simpleRing([
        [1, 1],
        [2, 2],
        [3, 3],
      ]),
    ).toBe(false);
    expect(
      simpleRing([
        [0, 0],
        [2, 3],
        [0, 2],
        [4, 0],
      ]),
    ).toBe(false);
    expect(
      simpleRing([
        [0, 0],
        [3, 0],
        [3, 3],
        [3, 0],
        [0, 3],
      ]),
    ).toBe(false);
  });
  it("суммирует участки в метрах", () => {
    expect(
      lineLength([
        [0, 0],
        [1, 0],
        [0, 0],
      ]),
    ).toBeCloseTo(222390.16, 1);
  });
});
