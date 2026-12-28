import { expect, it } from "vitest";
import { classifyDemand } from "./risk";

it("различает неполные данные и границы дефицита", () => {
  const check = (area?: number) => classifyDemand(area, 1000, 100, { low: 900, high: 1100 });
  expect(check()).toBe("Уточнить площадь");
  expect(classifyDemand(0, 1000, 100)).toBe("Мало наблюдений");
  expect(check(89)).toBe("Устойчивый дефицит");
  expect(check(90)).toBe("Возможен дефицит");
  expect(check(100)).toBe("Проверить запас");
  expect(check(110)).toBe("Запас площади");
});
