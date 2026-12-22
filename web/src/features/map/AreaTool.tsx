import type { Geometry, Polygon } from "geojson";
import { MapPin, PenLine, Ruler, Undo2 } from "lucide-react";
import type { Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { num } from "@/shared/format";
import { Button, IconButton } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/overlays";
import { toast } from "@/shared/ui/toast";
import s from "./map.module.css";

export const drawTools = [
  { mode: "point", label: "Что здесь? Выбрать точку", hint: "Узнать адрес и район точки", icon: MapPin },
  { mode: "area", label: "Выделить область", hint: "Посчитать объекты в области", icon: PenLine },
  { mode: "measure", label: "Измерить расстояние", hint: "Измерить длину линии", icon: Ruler },
] as const;
export type DrawMode = (typeof drawTools)[number]["mode"];
type Vertex = [number, number];
export interface Drawn {
  mode: DrawMode;
  geometry: Geometry;
}

/** Длина линии по сфере, м. */
export function lineLength(coords: number[][]): number {
  const r = 6_371_008.8;
  const rad = Math.PI / 180;
  let m = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lon1 = 0, lat1 = 0] = coords[i - 1] ?? [];
    const [lon2 = 0, lat2 = 0] = coords[i] ?? [];
    const dLat = (lat2 - lat1) * rad;
    const dLon = (lon2 - lon1) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    m += 2 * r * Math.asin(Math.sqrt(h));
  }
  return m;
}

/** Расстояние измерения: «850 м», «12,4 км». */
export function distanceText(m: number): string {
  return m < 1000 ? `${num(Math.round(m))} м` : `${num(m / 1000, 2)} км`;
}

// Контур с пересечениями нельзя однозначно использовать для перекрытия дорог.
export function simpleRing(vertices: Vertex[]) {
  const cross = (a: Vertex, b: Vertex, c: Vertex) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const origin = vertices[0];
  if (!origin || vertices.length < 3) return false;
  const edges = vertices.map((a, i) => [a, vertices[i + 1] ?? origin] as const);
  if (Math.abs(edges.reduce((sum, [a, b]) => sum + cross(origin, a, b), 0)) < 1e-14) return false;
  return !edges.some(([a, b], i) =>
    edges.some(([c, d], j) => {
      if (j <= i + 1 || (i === 0 && j === edges.length - 1)) return false;
      for (const k of [0, 1] as const)
        if (Math.max(a[k], b[k]) < Math.min(c[k], d[k]) || Math.min(a[k], b[k]) > Math.max(c[k], d[k])) return false;
      return cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
    }),
  );
}

// Линия и вершины — временный слой. Карта не меняет стиль при каждом касании.
export function AreaTool({
  map,
  mode,
  onMode,
  onDrawn,
}: {
  map: MapLibreMap | null;
  mode: DrawMode | null;
  onMode: (mode: DrawMode | null) => void;
  onDrawn: (d: Drawn) => void;
}) {
  if (!mode)
    return (
      <fieldset className={s.drawButtons} aria-label="Инструменты карты">
        {drawTools.map(({ mode, label, hint, icon: Icon }) => (
          <Tooltip key={mode} content={hint}>
            <IconButton aria-description={hint} label={label} isDisabled={!map} onPress={() => onMode(mode)}>
              <Icon size={17} />
            </IconButton>
          </Tooltip>
        ))}
      </fieldset>
    );
  return map ? <Sketch key={mode} map={map} mode={mode} close={() => onMode(null)} finish={onDrawn} /> : null;
}

export function Sketch({
  map,
  mode,
  close,
  finish,
  closure = false,
}: {
  closure?: boolean;
  map: MapLibreMap;
  mode: DrawMode;
  close: () => void;
  finish: (d: Drawn) => void;
}) {
  const [points, setPoints] = useState<Vertex[]>([]);
  const [, redraw] = useState(0);
  const point = mode === "point";
  const area = mode === "area";
  const ready = points.length >= (area ? 3 : 2);
  const complete = () => {
    const first = points[0];
    if (!ready || !first) return;
    if (area && !simpleRing(points)) {
      toast.error("Контур пересекается или не имеет площади. Вернитесь на шаг назад и поправьте точки.");
      return;
    }
    finish({
      mode,
      geometry: area
        ? { type: "Polygon", coordinates: [[...points, first]] }
        : { type: "LineString", coordinates: points },
    });
  };
  const accept = (v: Vertex) => {
    if (point) {
      finish({ mode, geometry: { type: "Point", coordinates: v } });
      return;
    }
    const near = (p: Vertex) => map.project(p).dist(map.project(v)) < 9;
    const end = area ? points[0] : points.at(-1);
    if (ready && end && near(end)) {
      complete();
      return;
    }
    if (points.length >= 499) {
      toast.error("Достигнут предел в 499 точек");
      return;
    }
    if (!points.some(near)) setPoints([...points, v]);
  };
  const handlers = useRef({ accept, close });
  handlers.current = { accept, close };
  useEffect(() => {
    const canvas = map.getCanvas();
    const dbl = map.doubleClickZoom.isEnabled();
    map.doubleClickZoom.disable();
    canvas.style.cursor = "crosshair";
    const click = (e: MapMouseEvent) => handlers.current.accept([e.lngLat.lng, e.lngLat.lat]);
    const change = () => redraw((x) => x + 1);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[role="dialog"],[role="menu"]'))
        handlers.current.close();
    };
    map.on("click", click);
    map.on("move", change);
    map.on("resize", change);
    window.addEventListener("keydown", key);
    return () => {
      map.off("click", click);
      map.off("move", change);
      map.off("resize", change);
      window.removeEventListener("keydown", key);
      canvas.style.cursor = "";
      if (dbl) map.doubleClickZoom.enable();
    };
  }, [map]);
  const projected = points.map((v) => map.project(v));
  const path = projected.map((p) => p.x + "," + p.y).join(" ");
  const metres = lineLength(points);
  const length = distanceText(metres);
  return (
    <>
      <svg aria-hidden className={s.sketch}>
        {area && ready ? (
          <polygon points={path} fill="currentColor" fillOpacity=".14" stroke="currentColor" strokeWidth="3" />
        ) : (
          <polyline points={path} fill="none" stroke="currentColor" strokeWidth="3" />
        )}
        {projected.map((p, i) => (
          <circle
            key={String(points[i])}
            cx={p.x}
            cy={p.y}
            r={i === 0 ? 6 : 5}
            fill="currentColor"
            stroke="white"
            strokeWidth="2"
          />
        ))}
      </svg>
      <section className={s.instruction} aria-label="Выбор на карте">
        <b>
          {point
            ? "Что здесь?"
            : area
              ? closure
                ? "Перекрытие дорог в области"
                : "Сводка по области"
              : "Расстояние по прямым"}
        </b>
        <span role="status">
          {point
            ? "Выберите точку для просмотра адреса и района."
            : area
              ? ready
                ? "Вершин — " +
                  points.length +
                  (closure ? ". Нажмите «Готово», чтобы добавить перекрытие." : ". Нажмите «Готово» для сводки.")
                : "Отметьте минимум три угла. Осталось " + (3 - points.length) + "."
              : ready
                ? "Длина линии — " + length + ". Можно добавить точки."
                : points.length
                  ? "Укажите вторую точку."
                  : "Укажите начало и конец линии на карте."}
        </span>
        <div className={s.drawActions}>
          {point ? (
            <Button
              size="sm"
              onPress={() => {
                const c = map.getCenter();
                accept([c.lng, c.lat]);
              }}
            >
              Взять центр
            </Button>
          ) : (
            <>
              <IconButton
                label="Убрать последнюю точку"
                isDisabled={!points.length}
                onPress={() => setPoints(points.slice(0, -1))}
              >
                <Undo2 size={16} />
              </IconButton>
              <Button size="sm" variant="primary" isDisabled={!ready} onPress={complete}>
                Готово
              </Button>
            </>
          )}
          <Button size="sm" onPress={close}>
            Отмена
          </Button>
        </div>
      </section>
    </>
  );
}
export const isPolygon = (g: Geometry): g is Polygon => g.type === "Polygon";
