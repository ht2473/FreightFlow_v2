import { expect, it } from "vitest";
import { basemapStyle } from "@/shared/map/basemap";
import { withImagery } from "./imagery";

it("схема не загружает снимки, гибрид сохраняет подписи и отдельный слой дорог", () => {
  const base = basemapStyle("light");
  expect(withImagery(base, "scheme", false, 1)).toBe(base);
  const photo = withImagery(base, "satellite", false, 1);
  expect(photo.layers.at(-1)?.type).toBe("raster");
  const hybrid = withImagery(base, "hybrid", true, 0.8);
  const top = hybrid.layers.slice(hybrid.layers.findIndex((l) => l.id === "sentinel") + 1);
  expect(top.some((l) => l.type === "symbol")).toBe(true);
  expect(top.some((l) => l.type === "line" && l["source-layer"] === "roads")).toBe(true);
  expect(hybrid.sources.imagery).not.toEqual(photo.sources.imagery);
  expect(base.sources.imagery).toBeUndefined();
});
