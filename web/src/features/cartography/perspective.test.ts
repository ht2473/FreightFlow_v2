import { expect, it } from "vitest";
import { detailZoom, overviewZoom, pitchAt } from "./perspective";

it("выпрямляет карту на обзорном масштабе и сохраняет выбранный наклон вблизи", () => {
  expect(pitchAt(9)).toBe(0);
  expect(pitchAt(overviewZoom)).toBe(0);
  expect(pitchAt(detailZoom)).toBe(53);
  expect(pitchAt(17, 38)).toBe(38);
  expect(pitchAt(12.75, 38)).toBe(19);
});

it("плавно меняет наклон по обе стороны прежнего порога", () => {
  let prev = 0;
  for (let i = 1000; i <= 1600; i++) {
    const next = pitchAt(i / 100);
    expect(next).toBeGreaterThanOrEqual(prev);
    expect(next - prev).toBeLessThan(0.25);
    prev = next;
  }
});
