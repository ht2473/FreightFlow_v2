import { Minus, Plus } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { IconButton } from "@/shared/ui";
import s from "./MapZoom.module.css";

export function MapZoom({ map, className = "" }: { map: MapLibreMap | null | undefined; className?: string }) {
  function zoom(step: number) {
    if (!map) return;
    const reduced =
      document.documentElement.hasAttribute("data-motion-off") ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const options = { duration: reduced ? 0 : 180 };
    if (step > 0) map.zoomIn(options);
    else map.zoomOut(options);
  }
  return (
    <div className={`${s.controls} ${className}`}>
      <IconButton label="Приблизить" isDisabled={!map} onPress={() => zoom(1)}>
        <Plus size={17} aria-hidden />
      </IconButton>
      <IconButton label="Отдалить" isDisabled={!map} onPress={() => zoom(-1)}>
        <Minus size={17} aria-hidden />
      </IconButton>
    </div>
  );
}
