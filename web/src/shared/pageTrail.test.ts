import { createMemoryHistory } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { dayLabel, dayNumber } from "./map/dataLayers";
import { createTrail } from "./pageTrail";

describe("Возврат к предыдущей странице", () => {
  it("не уводит за пределы приложения, восстанавливает список и отбрасывает заменённую ветку", () => {
    const history = createMemoryHistory({ initialEntries: ["/map"] });
    const trail = createTrail();
    const stop = trail.track(history);
    expect(trail.previous(0, "/map")).toBeUndefined();
    history.replace("/map?z=10");
    history.push("/map?open=x");
    expect(trail.at(1)?.values).toBe(trail.at(0)?.values);
    history.push("/facilities/x");
    expect(trail.previous(2, "/facilities/x")).toMatchObject({ path: "/map", card: true, delta: -1 });
    history.back();
    history.push("/network");
    expect(trail.at(2)?.path).toBe("/network");
    expect(trail.at(2)?.values).not.toBe(trail.at(1)?.values);
    stop();
  });
  it("не накапливает старые записи и не возвращает на уже отправленную форму", () => {
    const history = createMemoryHistory({ initialEntries: ["/dashboard"] });
    const trail = createTrail();
    const stop = trail.track(history);
    for (let i = 0; i < 30; i++) history.push("/map?z=" + i);
    history.push("/scenarios/new");
    history.push("/scenarios/1");
    expect(trail.at(0)).toBeUndefined();
    expect(trail.previous(32, "/scenarios/1")).toBeUndefined();
    stop();
  });
});
it("день работ меняется в полночь по Москве", () => {
  expect(dayLabel(dayNumber(new Date("2026-12-13T20:59:59Z")))).toBe("13.12.2026");
  expect(dayLabel(dayNumber(new Date("2026-12-13T21:00:00Z")))).toBe("14.12.2026");
});
