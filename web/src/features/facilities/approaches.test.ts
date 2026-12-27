import { describe, expect, it } from "vitest";
import { exceeds, parseGate } from "./approaches";

describe("Паспорт объекта", () => {
  it("принимает координаты, скопированные с карты", () => {
    expect(parseGate("55.71500, 37.65800")).toEqual({ lat: 55.715, lon: 37.658 });
    for (const s of ["37.658, 55.715", "0,0", "долгота", "55.715, 37.65, 12", "56,7;37,4"])
      expect(parseGate(s)).toBeUndefined();
  });
  it("учитывает габариты профиля и оставляет неопределённые пределы без оценки", () => {
    const truck = {
      code: "truck",
      name: "Тест",
      heightM: 3.5,
      widthM: 2.5,
      lengthM: 9,
      axleLoadT: 6,
      grossT: 14,
      payloadT: 8,
      ecoClass: 4,
      hazmat: false,
    };
    const rule = { kind: "maxheight", value: 3.5, directional: false };
    expect(exceeds(rule, truck)).toBe(false);
    expect(exceeds({ ...rule, value: 3 }, truck)).toBe(true);
    expect(exceeds({ ...rule, value: undefined }, truck)).toBe(false);
    expect(exceeds({ ...rule, kind: "maxweight", value: 10 }, truck)).toBe(true);
    expect(exceeds({ ...rule, kind: "maxaxleload", value: 10 }, truck)).toBe(false);
    expect(exceeds(rule, undefined)).toBe(false);
  });
});
