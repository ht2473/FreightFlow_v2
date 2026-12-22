import { Layers } from "lucide-react";
import type { StyleSpecification } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogTrigger, Popover } from "react-aria-components";
import { MapLibreMap } from "@/shared/map/instance";
import { Button, IconButton, popoverClass } from "@/shared/ui";
import { type Background, dates } from "./imagery";
import s from "./map.module.css";

export function ImageryControls({
  mode,
  detail,
  back,
  url,
  archive,
  opacity,
  change,
  setOpacity,
  compare,
  setCompare,
}: {
  mode: Background;
  detail: boolean;
  back: () => void;
  url: string;
  archive: boolean;
  opacity: number;
  change: (b: Background, a: boolean) => void;
  setOpacity: (o: number) => void;
  compare: boolean;
  setCompare: (on: boolean) => void;
}) {
  return (
    <DialogTrigger>
      <IconButton label="Подложка карты">
        <Layers size={17} color={mode === "scheme" ? undefined : "var(--acc-tx)"} />
      </IconButton>
      <Popover placement="left top" className={popoverClass} containerPadding={8}>
        <Dialog aria-label="Подложка карты" className={s.imagery}>
          <strong>Подложка карты</strong>
          <div>
            {(["scheme", "satellite", "hybrid"] as const).map((b, j) => (
              <Button
                key={b}
                size="sm"
                variant={mode === b ? "primary" : "default"}
                aria-pressed={mode === b}
                onPress={() => change(b, archive)}
              >
                {["Схема", "Спутник", "Гибрид"][j]}
              </Button>
            ))}
          </div>
          {mode !== "scheme" && (
            <>
              {detail && (
                <>
                  <small role="status">Здесь показана схема. Предел детализации Sentinel-2 — 10 м/пикс.</small>
                  <Button size="sm" onPress={back}>
                    К масштабу снимка
                  </Button>
                </>
              )}
              {!detail && (
                <>
                  <label>
                    Съёмка · 10 м/пикс.
                    <select
                      className="input"
                      value={archive ? "1" : "0"}
                      onChange={(e) => change(mode, e.target.value === "1")}
                    >
                      {dates.map((d, i) => (
                        <option key={d} value={i}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Непрозрачность снимка · {opacity}%
                    <input
                      type="range"
                      min="10"
                      max="100"
                      step="5"
                      value={opacity}
                      onChange={(e) => setOpacity(Number(e.target.value))}
                    />
                  </label>
                  <Button size="sm" onPress={() => setCompare(!compare)}>
                    {compare ? "Завершить сравнение" : "Сравнить две даты"}
                  </Button>
                  <small>Снимок для обзора района. При большем приближении и за границей покрытия видна схема.</small>
                </>
              )}
              <a
                className="btn btn-sm"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                title="Открыть центр карты в новой вкладке"
              >
                Спутник в Google Картах ↗
              </a>
            </>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

export function Swipe({
  map,
  style,
  archive,
  onFailure,
}: {
  map: MapLibreMap;
  style: StyleSpecification;
  archive: boolean;
  onFailure: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [split, set] = useState(50);
  const fail = useRef(onFailure);
  fail.current = onFailure;
  useEffect(() => {
    if (!ref.current) return;
    const camera = () => ({
      center: map.getCenter(),
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
    });
    const other = new MapLibreMap({
      container: ref.current,
      ...camera(),
      interactive: false,
      style,
      attributionControl: false,
    });
    const move = () => other.jumpTo(camera());
    const resize = () => {
      other.resize();
      move();
    };
    other.on("error", (e) => {
      if ("sourceId" in e && e.sourceId === "imagery") fail.current();
    });
    map.on("move", move);
    map.on("resize", resize);
    return () => {
      map.off("move", move);
      map.off("resize", resize);
      other.remove();
    };
  }, [map, style]);
  return (
    <>
      <div aria-hidden className={s.swipe} ref={ref} style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
      <div className={s.split} style={{ left: `${split}%` }} />
      <div className={s.slider}>
        <span>{dates[archive ? 0 : 1]}</span>
        <input
          aria-label="Граница снимков"
          type="range"
          min="0"
          max="100"
          value={split}
          onChange={(e) => set(Number(e.target.value))}
        />
        <span>{dates[archive ? 1 : 0]}</span>
      </div>
    </>
  );
}
