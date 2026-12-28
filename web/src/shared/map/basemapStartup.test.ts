import type { Map as MapLibreMap, StyleSpecification } from "maplibre-gl";
import { expect, it, vi } from "vitest";
import { basemapStartup } from "./basemapStartup";

it("восстанавливает текущую подложку по кадрам, не меняя маршрут и скрытую карту", () => {
  const handlers = new Map<string, (event?: unknown) => void>();
  const container = { isConnected: false };
  const setPaintProperty = vi.fn();
  const map = {
    getContainer: () => container,
    setPaintProperty,
    triggerRepaint: vi.fn(),
    on: (type: string, handler: () => void) => handlers.set(type, handler),
    off: (type: string) => handlers.delete(type),
  } as unknown as MapLibreMap;
  const startup = basemapStartup();
  const done = vi.fn();
  startup.attach(map, done);
  const style: StyleSpecification = {
    version: 8,
    sources: {},
    layers: [
      { id: "roads", source: "basemap", type: "line", paint: { "line-opacity": 0.7 } },
      { id: "city", source: "basemap", type: "symbol", layout: { "text-field": "Москва", "icon-image": "city" } },
      { id: "route", source: "route", type: "line" },
    ],
  };
  const first = startup.transformStyle(undefined, style);
  expect(first.layers[0]?.paint).toEqual({ "line-opacity": 0 });
  expect(first.layers[1]?.paint).toEqual({ "text-opacity": 0, "icon-opacity": 0 });
  expect(first.layers[2]).toBe(style.layers[2]);
  handlers.get("sourcedata")?.({ sourceId: "route", tile: {} });
  handlers.get("sourcedata")?.({ sourceId: "basemap" });
  expect(handlers.has("render")).toBe(false);
  handlers.get("sourcedata")?.({ sourceId: "basemap", tile: {} });
  handlers.get("render")?.();
  expect(setPaintProperty).not.toHaveBeenCalled();
  container.isConnected = true;
  handlers.get("render")?.();
  expect(setPaintProperty.mock.calls).toEqual([["roads", "line-opacity", 0.7]]);
  startup.transformStyle(first, {
    ...style,
    layers: [
      { id: "station", source: "basemap", type: "symbol", layout: { "text-field": "Вокзал", "icon-image": "train" } },
    ],
  });
  handlers.get("render")?.();
  expect(setPaintProperty).toHaveBeenLastCalledWith("station", "text-opacity", undefined);
  handlers.get("render")?.();
  expect(setPaintProperty).toHaveBeenLastCalledWith("station", "icon-opacity", undefined);
  expect(setPaintProperty).toHaveBeenCalledTimes(3);
  expect(done).toHaveBeenCalledOnce();
  expect(handlers.size).toBe(0);
  expect(startup.transformStyle(first, style)).toBe(style);
});
