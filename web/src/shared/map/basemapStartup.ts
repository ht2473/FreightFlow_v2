import type { Map as MapLibreMap, MapSourceDataEvent, StyleSpecification } from "maplibre-gl";
import { BASEMAP_SOURCE } from "./basemap";

// WebGL собирает программы синхронно при первой отрисовке тайла. Пока рисуются
// заливки, данные дорог и шрифты уже загружаются. Настройки слоёв пользователя не меняем.
export function basemapStartup() {
  type Restore = (map: MapLibreMap) => void;
  const lines: Restore[] = [];
  const text: Restore[] = [];
  const icons: Restore[] = [];
  const pending = [lines, text, icons];

  function transformStyle(_previous: StyleSpecification | undefined, next: StyleSpecification): StyleSpecification {
    if (!pending.length) return next;
    // До первого тайла могла смениться тема или страница. Восстанавливаем только последний стиль.
    for (const batch of pending) batch.length = 0;
    const layers = next.layers.map((layer) => {
      if (!("source" in layer) || layer.source !== BASEMAP_SOURCE) return layer;
      if (layer.type === "line" && pending.includes(lines)) {
        lines.push((map) => map.setPaintProperty(layer.id, "line-opacity", layer.paint?.["line-opacity"]));
        return { ...layer, paint: { ...layer.paint, "line-opacity": 0 } };
      }
      if (layer.type === "symbol") {
        const paint = { ...layer.paint };
        if (pending.includes(text) && layer.layout?.["text-field"]) {
          text.push((map) => map.setPaintProperty(layer.id, "text-opacity", layer.paint?.["text-opacity"]));
          paint["text-opacity"] = 0;
        }
        if (layer.layout?.["icon-image"]) {
          icons.push((map) => map.setPaintProperty(layer.id, "icon-opacity", layer.paint?.["icon-opacity"]));
          paint["icon-opacity"] = 0;
        }
        return { ...layer, paint };
      }
      return layer;
    });
    return { ...next, layers };
  }

  function attach(map: MapLibreMap, done: () => void) {
    const onData = (event: MapSourceDataEvent) => {
      if (event.sourceId !== BASEMAP_SOURCE || !event.tile) return;
      map.off("sourcedata", onData);
      map.on("render", advance);
    };
    const advance = () => {
      if (!map.getContainer().isConnected) return;
      const batch = pending.shift();
      if (batch) {
        for (const restore of batch) restore(map);
        batch.length = 0;
      }
      if (pending.length) map.triggerRepaint();
      else {
        map.off("render", advance);
        done();
      }
    };
    map.on("sourcedata", onData);
  }
  return { transformStyle, attach };
}
