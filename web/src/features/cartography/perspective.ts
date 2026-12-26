import type { MapLibreMap } from "@/shared/map/instance";

export const overviewZoom = 11;
export const detailZoom = 14.5;

export function pitchAt(zoom: number, maxPitch = 53) {
  const t = Math.max(0, Math.min(1, (zoom - overviewZoom) / (detailZoom - overviewZoom)));
  return maxPitch * t * t * (3 - 2 * t);
}

export function bindPerspective(map: MapLibreMap, focus: boolean) {
  if (focus) map.jumpTo({ pitch: pitchAt(detailZoom), zoom: Math.max(map.getZoom(), detailZoom) });
  let previous = map.getZoom();
  let preferred = previous >= detailZoom ? map.getPitch() : 53;
  // Меняем угол в том же кадре, не прерывая анимацию масштаба или синхронизацию карт.
  map.setTransformCameraUpdate(({ zoom, pitch }) => {
    if (zoom === previous) {
      if (zoom >= detailZoom) preferred = pitch;
      return {};
    }
    previous = zoom;
    return { pitch: pitchAt(zoom, preferred) };
  });
  return () => map.setTransformCameraUpdate(null);
}
