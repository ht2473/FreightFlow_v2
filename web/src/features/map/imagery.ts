import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

export const dates = ["25.10–01.11.2026", "10.09.2026"] as const;
export const bounds: [number, number, number, number] = [36.08, 55.05, 38.94, 56.48];
export type Background = "scheme" | "satellite" | "hybrid";

// Схема остаётся видимой за пределами снимка и до прихода растровых тайлов.
export function withImagery(
  base: StyleSpecification,
  background: Background,
  archive: boolean,
  opacity: number,
): StyleSpecification {
  if (background === "scheme") return base;
  const id = archive ? "20260910" : "20261101";
  const image: LayerSpecification = {
    id: "sentinel",
    type: "raster",
    source: "imagery",
    paint: {
      "raster-opacity": opacity,
      "raster-saturation": 0.1,
      "raster-contrast": 0.08,
      "raster-brightness-min": 0.04,
      "raster-fade-duration": 0,
    },
  };
  const overlays: LayerSpecification[] = [];
  if (background === "hybrid") {
    for (const l of base.layers) {
      if (l.type === "line" && ["roads", "boundaries"].includes(l["source-layer"] ?? "")) {
        overlays.push({
          ...l,
          id: "photo-" + l.id,
          paint: { ...l.paint, "line-opacity": l["source-layer"] === "boundaries" ? 0.56 : 0.36 },
        });
      }
      if (l.type === "symbol") {
        overlays.push({
          ...l,
          id: "photo-" + l.id,
          paint: { ...l.paint, "text-color": "#fff", "text-halo-color": "#1d2340", "text-halo-width": 1.5 },
        });
      }
    }
  }
  return {
    ...base,
    sources: {
      ...base.sources,
      imagery: {
        type: "raster",
        tiles: [`${location.origin}/map/imagery/${id}/{z}/{x}/{y}.webp`],
        tileSize: 256,
        bounds,
        minzoom: 5,
        maxzoom: 13,
      },
    },
    layers: [...base.layers.filter((l) => l.type !== "symbol"), image, ...overlays],
  };
}

// В проекции карты на широте Москвы при z=12 один пиксель экрана занимает около 10,8 м.
export const overviewZoom = 12;
export function displayMode(mode: Background, zoom: number): Background {
  return zoom > 12.35 ? "scheme" : mode;
}
export function detailUrl(lon: number, lat: number, zoom: number) {
  const params = new URLSearchParams({
    api: "1",
    map_action: "map",
    center: `${lat.toFixed(5)},${lon.toFixed(5)}`,
    zoom: String(Math.max(17, Math.min(20, Math.round(zoom) + 1))),
    basemap: "satellite",
  });
  return `https://www.google.com/maps/@?${params}`;
}
