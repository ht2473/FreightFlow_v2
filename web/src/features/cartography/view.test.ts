import { defaultParseSearch, defaultStringifySearch } from "@tanstack/react-router";
import { expect, it } from "vitest";
import { mapSearchSchema, readOpacity, viewParams } from "../map/state";
import { localLink, viewSummary } from "../workspaces/project";
import { workspaceSearch } from "../workspaces/search";
import type { Zone } from "./layers";
import { atlasLink, atlasSearchSchema, type Camera, cameraOf, readZone } from "./view";

const origin = "https://freightflow.test";
const camera: Camera = { center: [37.61, 55.72], zoom: 13.33, bearing: -30, pitch: 34.125 };

it("в общем виде восстанавливает ракурс, два снимка, тематические слои и границы зоны", () => {
  const zone: Zone = [
    [37.4, 55.5],
    [37.8, 55.9],
  ];
  const href = atlasLink(camera, "buildings", "2026-12-26", { mode: "heat", day: "2026-12-17" }, zone);
  const state = atlasSearchSchema.parse(defaultParseSearch(new URL(href, origin).search));
  expect(cameraOf(state)).toEqual(camera);
  expect(readZone(state.zone)).toEqual(zone);
  expect(state).toMatchObject({ mode: "buildings", compare: "heat", day: "2026-12-26", other: "2026-12-17" });
  expect(localLink(origin + href, origin)).toBe(href);
  expect(workspaceSearch.parse({ resource: href })).toEqual({ resource: href });
  expect(viewSummary(href)).toContain("Плотность объектов");
});

it("в проект попадает только полный вид с допустимыми параметрами", () => {
  const href = atlasLink(camera, "area", "2026-12-26");
  expect(localLink(href, origin)).toBe(href);
  for (const tail of ["&file=points.csv", "&compare=heat", "&zone=37,55:36,54", "&pitch=12", "&other=2026-12-17"]) {
    expect(localLink(href + tail, origin)).toBe("");
  }
  expect(localLink("https://another.test" + href, origin)).toBe("");
  expect(localLink("/cartography?mode=area", origin)).toBe("");
  expect(atlasSearchSchema.parse({ c: "bad", z: 99 })).toEqual({});
});

it("общая карта сохраняет фильтры, метку и прозрачность видимых слоёв без открытой карточки", () => {
  const params = viewParams(
    { c: "37.62,55.71", z: 12, ft: "warehouse", open: "id", pin: "37,55", pt: "Старая метка" },
    new Set(["facilities", "road_works"]),
    { facilities: 0.45, road_works: 1, hidden: 0.3 },
    20500,
    [37.612, 55.73],
  );
  const query = defaultStringifySearch(params);
  const restored = mapSearchSchema.parse(defaultParseSearch(query));
  expect(restored).toMatchObject({
    c: "37.62,55.71",
    z: 12,
    ft: "warehouse",
    l: "facilities,road_works",
    day: 20500,
    pin: "37.61200,55.73000",
  });
  expect(restored.open).toBeUndefined();
  expect(restored.pt).toBeUndefined();
  expect(readOpacity(restored.alpha ?? "")).toEqual({ facilities: 0.45 });
  expect(readOpacity("bad:1,a:99,p:-5,road:20")).toEqual({ road: 0.2 });
  const empty = viewParams({}, new Set(), {}, 20500, null);
  expect(defaultParseSearch(defaultStringifySearch(empty))).toMatchObject({ l: "", alpha: "" });
});
