import { expect, it } from "vitest";
import { basemapStyle } from "@/shared/map/basemap";
import { detailUrl, displayMode, withImagery } from "./imagery";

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

it("детальный вид сохраняет исходную схему, обратный переход восстанавливает выбранный режим", () => {
  for (const mode of ["satellite", "hybrid"] as const) {
    expect(displayMode(mode, 13.59)).toBe("scheme");
    expect(displayMode(mode, 12)).toBe(mode);
  }
  expect(displayMode("scheme", 9.76)).toBe("scheme");
  const url = new URL(detailUrl(37.65604, 55.68425, 13.59));
  expect(url.searchParams.get("center")).toBe("55.68425,37.65604");
  expect(url.searchParams.get("basemap")).toBe("satellite");
});
