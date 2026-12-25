import { expect, it } from "vitest";
import { graphWarning } from "./graphAge";

it("отличает неизвестную дату от давнего и свежего графа", () => {
  const now = Date.parse("2026-03-31T00:00:00Z");
  expect(graphWarning("2026-03-01T00:00:00Z", now)).toBe("");
  expect(graphWarning("2026-02-28T00:00:00Z", now)).toContain("30 дней");
  for (const date of [undefined, "", "2027-03-01"]) expect(graphWarning(date, now)).toContain("подтвердить");
});
