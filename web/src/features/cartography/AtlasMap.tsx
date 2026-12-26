import type { FeatureCollection } from "geojson";
import type { GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { BASEMAP_SOURCE, basemapStyle } from "@/shared/map/basemap";
import { readPalette } from "@/shared/map/dataLayers";
import { featureHover } from "@/shared/map/featureHover";
import { DEFAULT_VIEW, lockToBounds, MapLibreMap } from "@/shared/map/instance";
import { emptyStyle, useBasemapAvailable } from "@/shared/map/style";
import { Button } from "@/shared/ui";
import { MapZoom } from "@/shared/ui/MapZoom";
import { toast } from "@/shared/ui/toast";
import { useResolvedTheme } from "@/shared/useResolvedTheme";
import { mapImage } from "../map/exportImage";
import s from "./atlas.module.css";
import { bounds, type Zone, zoneGeometry } from "./layers";
import { bindPerspective, detailZoom, overviewZoom } from "./perspective";

import { type AtlasMode, type Camera, styles } from "./view";
export const legends = {
  points: "Одна точка — один объект",
  heat: "От синего к красному — выше локальная плотность при текущем масштабе",
  buildings: "В 3D показаны здания с указанной высотой. Остальные видны контурами.",
  area: "Площадь застройки, м² · до 1 000, до 10 000, от 10 000",
  confidence: "Достоверность записи · до 50%, до 80%, от 80%",
};
const classes = [
  ["#199b91", "Менее 1 000 м²", "Ниже 50%"],
  ["#7064ed", "От 1 000 до 10 000 м²", "От 50 до 80%"],
  ["#3d369e", "От 10 000 м²", "От 80%"],
  ["#818797", "Нет данных", "Нет данных"],
] as const;
const empty: FeatureCollection = { type: "FeatureCollection", features: [] };

export function AtlasMap({
  title,
  mode,
  features,
  custom,
  zone,
  peer,
  tilted,
  initial,
  onMap,
  onPoint,
}: {
  title: string;
  mode: AtlasMode;
  features: FeatureCollection;
  custom: FeatureCollection;
  zone?: Zone;
  tilted: boolean;
  initial?: Camera;
  peer?: MapLibreMap | null;
  onMap?: (map: MapLibreMap | null) => void;
  onPoint?: (p: [number, number]) => void;
}) {
  const view = useRef<Camera | undefined>(initial);
  const lastLayer = useRef<FeatureCollection | null>(null);
  const in3D = useRef(!!initial && tilted);
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [error, setError] = useState(false);
  const [preview, setPreview] = useState("");
  const [info, setInfo] = useState("");
  const theme = useResolvedTheme();
  const available = useBasemapAvailable().data;
  useEffect(() => {
    if (!host.current || available === undefined) return;
    let m: MapLibreMap;
    try {
      m = new MapLibreMap({
        container: host.current,
        style: available ? basemapStyle(theme) : emptyStyle(theme, readPalette()),
        ...(view.current ?? DEFAULT_VIEW),
        pixelRatio: Math.min(window.devicePixelRatio, 2),
        maxZoom: 18,
        attributionControl: false,
        locale: { "Map.Title": "Картографическая студия" },
      });
    } catch {
      setError(true);
      return;
    }
    lockToBounds(m);
    m.once("load", () => {
      if (available)
        m.addLayer({
          id: "city",
          source: BASEMAP_SOURCE,
          "source-layer": "buildings",
          type: "fill-extrusion",
          minzoom: overviewZoom,
          layout: { visibility: "none" },
          filter: [">", ["to-number", ["get", "height"], 0], 0],
          paint: {
            "fill-extrusion-height": ["to-number", ["get", "height"], 0],
            "fill-extrusion-color": theme === "light" ? "#9dace4" : "#697ab6",
            "fill-extrusion-opacity": [
              "interpolate",
              ["linear"],
              ["zoom"],
              overviewZoom,
              0,
              12,
              0.23,
              13.5,
              0.65,
              detailZoom,
              0.8,
            ],
          },
        });
      for (const id of ["registry", "zone", "user"]) m.addSource(id, { type: "geojson", data: empty });
      m.addLayer({
        id: "heat",
        type: "heatmap",
        source: "registry",
        paint: { "heatmap-radius": 26, "heatmap-opacity": 0.8 },
      });
      for (const id of ["user", "zone"]) {
        const color = id === "user" ? "#b26019" : "#188b86";
        m.addLayer({
          id: id + "Fill",
          source: id,
          type: "fill",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: { "fill-color": color, "fill-opacity": 0.16 },
        });
        m.addLayer({
          id: id + "Outline",
          source: id,
          type: "line",
          filter: ["!=", ["geometry-type"], "Point"],
          paint: { "line-color": color, "line-width": 2 },
        });
      }
      m.addLayer({
        id: "points",
        source: "registry",
        type: "circle",
        paint: {
          "circle-color": "#574ce7",
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 3, 14, 7],
          "circle-stroke-width": 1,
          "circle-stroke-color": "#fff",
        },
      });
      m.addLayer({
        id: "pins",
        source: "user",
        type: "circle",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 6,
          "circle-color": "#dc7712",
          "circle-stroke-color": "#fff",
          "circle-stroke-width": 2,
        },
      });
      setError(false);
      setMap(m);
      onMap?.(m);
    });
    return () => {
      view.current = {
        center: m.getCenter().toArray(),
        zoom: m.getZoom(),
        pitch: m.getPitch(),
        bearing: m.getBearing(),
      };
      onMap?.(null);
      setMap(null);
      m.remove();
    };
  }, [theme, available, onMap]);
  useEffect(() => {
    if (!map || !peer) return;
    let pending = false;
    const sync = (src: MapLibreMap, dest: MapLibreMap) => {
      if (pending) return;
      if (
        src.getZoom() === dest.getZoom() &&
        src.getPitch() === dest.getPitch() &&
        src.getBearing() === dest.getBearing() &&
        src.getCenter().lng === dest.getCenter().lng &&
        src.getCenter().lat === dest.getCenter().lat
      )
        return;
      pending = true;
      try {
        dest.jumpTo({ center: src.getCenter(), zoom: src.getZoom(), pitch: src.getPitch(), bearing: src.getBearing() });
      } finally {
        pending = false;
      }
    };
    const a = () => sync(peer, map),
      b = () => sync(map, peer);
    a();
    map.on("move", b);
    peer.on("move", a);
    return () => {
      map.off("move", b);
      peer.off("move", a);
    };
  }, [map, peer]);
  useEffect(() => {
    if (!map) return;
    const layers = custom.features.length ? ["pins", "userOutline", "userFill"] : [];
    if (features.features.length && mode !== "heat") layers.push("points");
    const describe = (e: MapMouseEvent) => {
      if (!layers.length) return "";
      const { x, y } = e.point;
      let hit = map.queryRenderedFeatures(e.point, { layers })[0];
      if (!hit && e.type === "click" && window.matchMedia("(pointer: coarse)").matches) {
        hit = map.queryRenderedFeatures(
          [
            [x - 8, y - 8],
            [x + 8, y + 8],
          ],
          { layers },
        )[0];
      }
      const f = hit?.properties;
      if (!f) return "";
      return [
        f.name || f.address || "Без названия",
        f.area != null ? Math.round(f.area) + " м²" : "",
        f.confidence != null ? Math.round(f.confidence * 100) + "%" : "",
      ]
        .filter(Boolean)
        .join(" · ");
    };
    const click = (e: MapMouseEvent) => {
      if (onPoint) onPoint([e.lngLat.lng, e.lngLat.lat]);
      else setInfo(describe(e));
    };
    const canvas = map.getCanvas();
    canvas.style.cursor = onPoint ? "crosshair" : "";
    const stop = onPoint ? undefined : featureHover(map, describe, setPreview);
    map.on("click", click);
    return () => {
      stop?.();
      canvas.style.cursor = "";
      map.off("click", click);
    };
  }, [map, onPoint, features, custom, mode]);
  useEffect(() => {
    if (!map) return;
    map.getSource<GeoJSONSource>("registry")?.setData(features);
    map
      .getSource<GeoJSONSource>("zone")
      ?.setData(zone ? { type: "Feature", properties: {}, geometry: zoneGeometry(zone) } : empty);
    setInfo("");
  }, [map, features, zone]);
  useEffect(() => {
    if (!map) return;
    setInfo("");
    map.getSource<GeoJSONSource>("user")?.setData(custom);
    if (custom.features.length && custom !== lastLayer.current) {
      map.fitBounds(bounds(custom), { padding: 42, maxZoom: 15, duration: 0 });
    }
    lastLayer.current = custom;
  }, [custom, map]);
  useEffect(() => {
    if (!map) return;
    setInfo("");
    if (map.getLayer("city")) map.setLayoutProperty("city", "visibility", mode === "buildings" ? "visible" : "none");
    map.setLayoutProperty("points", "visibility", mode === "heat" ? "none" : "visible");
    map.setLayoutProperty("heat", "visibility", mode === "heat" ? "visible" : "none");
    map.setPaintProperty(
      "points",
      "circle-color",
      mode === "area" || mode === "confidence"
        ? [
            "case",
            ["==", ["get", mode], null],
            "#818797",
            [
              "step",
              ["get", mode],
              "#199b91",
              mode === "area" ? 1000 : 0.5,
              "#7064ed",
              mode === "area" ? 10000 : 0.8,
              "#3d369e",
            ],
          ]
        : "#574ce7",
    );
  }, [map, mode]);
  useEffect(() => {
    if (!map) return;
    const entering = tilted && !in3D.current;
    const leaving = !tilted && in3D.current;
    in3D.current = tilted;
    if (tilted) return bindPerspective(map, entering && !!onMap);
    if (leaving) map.jumpTo({ pitch: 0, bearing: 0 });
  }, [map, tilted, onMap]);
  const scale =
    mode === "area" || mode === "confidence"
      ? classes.map(([color, area, confidence]) => ({ color, text: mode === "area" ? area : confidence }))
      : [];
  async function save() {
    if (!map) return;
    try {
      const b = await mapImage(map, {
        title:
          title +
          " · " +
          styles[mode] +
          " · " +
          (scale.length ? "Цветовые диапазоны" : legends[mode]) +
          (custom.features.length ? " · с пользовательским слоем" : ""),
        layers: [],
        scale,
        palette: readPalette(),
        basemap: !!available,
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = "FreightFlow-" + title + ".png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch {
      toast.error("Не удалось сохранить карту");
    }
  }
  return (
    <div className={s.pane}>
      <div className={s.heading}>
        <strong>{title}</strong>
        <Button size="sm" isDisabled={!map} onPress={() => void save()}>
          Скачать PNG
        </Button>
      </div>
      <div className={s.frame}>
        <div ref={host} className={s.map} />
        {error ? <p role="alert">Для просмотра нужен WebGL 2</p> : <MapZoom map={map} rotation={tilted} />}
        {preview && !info && (
          <span className={s.info} role="tooltip">
            {preview}
          </span>
        )}
        {info && !onPoint && (
          <button type="button" className={s.info} onClick={() => setInfo("")}>
            {info} ×
          </button>
        )}
      </div>
      <div className={s.key}>
        {scale.length ? (
          scale.map(({ color, text }) => (
            <span key={color}>
              <i style={{ background: color }} />
              {text}
            </span>
          ))
        ) : (
          <span>
            {mode === "heat" && <i className={s.range} />}
            {legends[mode]}
          </span>
        )}
        {custom.features.length > 0 && (
          <span>
            <i style={{ background: "#dc7712" }} />
            Свой слой
          </span>
        )}
      </div>
      {mode === "buildings" && available && (
        <span className={s.hint}>
          Поворот карты — правой кнопкой мыши или двумя пальцами. Стрелка возвращает север наверх.
        </span>
      )}
      <span className={s.credit}>{available ? "© OpenStreetMap · Protomaps" : "Подложка недоступна"}</span>
    </div>
  );
}
