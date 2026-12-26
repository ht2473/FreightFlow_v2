import { Minus, Navigation2, Plus, RotateCcw, RotateCw } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { IconButton } from "@/shared/ui";
import s from "./MapZoom.module.css";

export function MapZoom({
  map,
  className = "",
  rotation = false,
}: {
  rotation?: boolean;
  map: MapLibreMap | null | undefined;
  className?: string;
}) {
  const north = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!map || !rotation) return;
    const update = () => {
      if (north.current) north.current.style.transform = `rotate(${-map.getBearing()}deg)`;
    };
    update();
    map.on("rotate", update);
    return () => {
      map.off("rotate", update);
    };
  }, [map, rotation]);
  function motion() {
    const reduced =
      document.documentElement.hasAttribute("data-motion-off") ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return { duration: reduced ? 0 : 180 };
  }
  function zoom(step: number) {
    if (!map) return;
    const options = motion();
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
      {rotation && map && (
        <>
          <IconButton label="Повернуть влево" onPress={() => map.rotateTo(map.getBearing() - 30, motion())}>
            <RotateCcw size={17} aria-hidden />
          </IconButton>
          <IconButton label="Вернуть север наверх" onPress={() => map.resetNorth(motion())}>
            <Navigation2 ref={north} size={17} fill="currentColor" aria-hidden />
          </IconButton>
          <IconButton label="Повернуть вправо" onPress={() => map.rotateTo(map.getBearing() + 30, motion())}>
            <RotateCw size={17} aria-hidden />
          </IconButton>
        </>
      )}
    </div>
  );
}
