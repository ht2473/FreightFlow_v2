import type { Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";

/** Проверяем только доступные для выбора слои, не чаще одного раза за кадр. */
export function featureHover(
  map: MapLibreMap,
  pick: (event: MapMouseEvent) => string | boolean,
  preview?: (text: string) => void,
) {
  const canvas = map.getCanvas();
  let frame: number | undefined;
  let latest: MapMouseEvent;
  let current: string | boolean = false;
  function show(next: string | boolean) {
    if (current === next) return;
    current = next;
    canvas.style.cursor = next ? "pointer" : "";
    preview?.(typeof next === "string" ? next : "");
  }
  function update() {
    frame = undefined;
    if (!map.isMoving()) show(pick(latest));
  }
  function move(event: MapMouseEvent) {
    if (event.originalEvent.buttons || map.isMoving()) return;
    latest = event;
    frame ??= requestAnimationFrame(update);
  }
  function clear() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    show(false);
  }
  map.on("mousemove", move);
  map.on("mouseout", clear);
  map.on("movestart", clear);
  map.on("resize", clear);
  return () => {
    map.off("mousemove", move);
    map.off("mouseout", clear);
    map.off("movestart", clear);
    map.off("resize", clear);
    clear();
  };
}
