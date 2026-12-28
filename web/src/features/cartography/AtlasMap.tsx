import type { FeatureCollection } from "geojson";
import type { GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { BASEMAP_SOURCE, basemapStyle, type MapTheme } from "@/shared/map/basemap";
import { readPalette } from "@/shared/map/dataLayers";
import { featureHover } from "@/shared/map/featureHover";
import { DEFAULT_VIEW, lockToBounds, MapLibreMap, mountMap, onStyleReady, unmountMap } from "@/shared/map/instance";
import { emptyStyle, useBasemapAvailable } from "@/shared/map/style";
import { motionAllowed } from "@/shared/motion";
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
const heights = [
  { color: "#9dace4", text: "До 15 м" },
  { color: "#6f79d4", text: "15–40 м" },
  { color: "#5050b5", text: "От 40 м" },
];

function atlasStyle(theme: MapTheme, available: boolean) {
  const style = available ? basemapStyle(theme) : emptyStyle(theme, readPalette());
  if (available)
    style.layers.push({
      id: "city",
      source: BASEMAP_SOURCE,
      "source-layer": "buildings",
      type: "fill-extrusion",
      minzoom: overviewZoom,
      layout: { visibility: "none" },
      filter: [">", ["to-number", ["get", "height"], 0], 0],
      paint: {
        "fill-extrusion-height": ["to-number", ["get", "height"], 0],
        "fill-extrusion-color": ["step", ["to-number", ["get", "height"], 0], "#9dace4", 15, "#6f79d4", 40, "#5050b5"],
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
  for (const id of ["registry", "zone", "user", "draft"]) style.sources[id] = { type: "geojson", data: empty };
  style.layers.push({
    id: "heat",
    type: "heatmap",
    layout: { visibility: "none" },
    source: "registry",
    paint: { "heatmap-radius": 26, "heatmap-opacity": 0.8 },
  });
  for (const id of ["user", "zone"]) {
    const color = id === "user" ? "#b26019" : "#188b86";
    style.layers.push({
      id: id + "Fill",
      source: id,
      type: "fill",
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": color, "fill-opacity": 0.16 },
    });
    style.layers.push({
      id: id + "Outline",
      source: id,
      type: "line",
      filter: ["!=", ["geometry-type"], "Point"],
      paint: { "line-color": color, "line-width": 2 },
    });
  }
  style.layers.push({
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
  style.layers.push({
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
  style.layers.push({
    id: "outline",
    type: "line",
    source: "draft",
    filter: ["!=", ["geometry-type"], "Point"],
    paint: { "line-width": 3, "line-color": "#dd7308", "line-dasharray": [2, 1] },
  });
  style.layers.push({
    id: "nodes",
    type: "circle",
    source: "draft",
    filter: ["==", ["geometry-type"], "Point"],
    paint: {
      "circle-radius": ["case", ["get", "selected"], 9, 5],
      "circle-color": ["case", ["get", "selected"], "#574ce7", "#dd7308"],
      "circle-stroke-width": 2,
      "circle-stroke-color": "#fff",
    },
  });

  return style;
}

export function AtlasMap({
  title,
  mode,
  features,
  custom,
  focusLayer,
  sketch,
  caption,
  pending,
  loading,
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
  focusLayer: FeatureCollection;
  sketch: FeatureCollection;
  caption?: string;
  pending: boolean;
  loading: boolean;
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
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState("");
  const [info, setInfo] = useState("");
  const theme = useResolvedTheme();
  const available = useBasemapAvailable().data;
  useEffect(() => {
    if (!host.current || available === undefined) return;
    const style = atlasStyle(theme, available);
    const camera = view.current ?? DEFAULT_VIEW;
    const element = host.current;
    let m: MapLibreMap;
    let cancel: (() => void) | undefined;
    const ready = () => {
      if (!m.getLayer("points")) return;
      setError(false);
      setMap(m);
      onMap?.(m);
    };
    if (onMap) {
      // Первая карта использует тот же WebGL-контекст, что и остальные разделы.
      const shared = mountMap(element, { ...camera, style });
      if (!shared) return () => unmountMap();
      m = shared;
      m.dragRotate.enable();
      m.touchPitch.enable();
      m.touchZoomRotate.enableRotation();
      m.keyboard.enableRotation();
      m.getCanvas().setAttribute("aria-label", "Картографическая студия");
      cancel = onStyleReady(m, () => {
        m.setStyle(style, { diff: true });
        m.on("render", painted);
        m.triggerRepaint();
      });
    } else {
      try {
        m = new MapLibreMap({
          container: element,
          style,
          ...camera,
          pixelRatio: Math.min(window.devicePixelRatio, 2),
          maxZoom: 18,
          attributionControl: false,
          locale: { "Map.Title": "Карта для сравнения" },
        });
      } catch {
        setError(true);
        return;
      }
      lockToBounds(m);
      m.once("load", ready);
    }
    function painted() {
      if (!m.getLayer("points")) return;
      m.off("render", painted);
      ready();
    }
    const ratio = m.getPixelRatio();
    return () => {
      cancel?.();
      m.off("render", painted);
      m.off("load", ready);
      view.current = {
        center: m.getCenter().toArray(),
        zoom: m.getZoom(),
        pitch: m.getPitch(),
        bearing: m.getBearing(),
      };
      onMap?.(null);
      setMap(null);
      if (onMap) {
        m.dragRotate.disable();
        m.touchPitch.disable();
        m.touchZoomRotate.disableRotation();
        m.keyboard.disableRotation();
        m.getCanvas().setAttribute("aria-label", "Карта");
        if (m.getPixelRatio() !== ratio) m.setPixelRatio(ratio);
        unmountMap();
      } else {
        m.remove();
      }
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
    if (mode === "buildings" && map.getLayer("city")) layers.push("city");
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
      if (hit?.layer.id === "city")
        return `${f.name || "Здание"} · высота ${Number(f.height).toLocaleString("ru-RU")} м по подложке`;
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
    if (!loading) map.getSource<GeoJSONSource>("registry")?.setData(features);
    setInfo("");
  }, [map, features, loading]);
  useEffect(() => {
    if (!map) return;
    map
      .getSource<GeoJSONSource>("zone")
      ?.setData(zone ? { type: "Feature", properties: {}, geometry: zoneGeometry(zone) } : empty);
    setInfo("");
  }, [map, zone]);
  useEffect(() => {
    if (!map) return;
    setInfo("");
    map.getSource<GeoJSONSource>("user")?.setData(custom);
    if (focusLayer.features.length && focusLayer !== lastLayer.current) {
      map.fitBounds(bounds(focusLayer), { padding: 42, maxZoom: 15, duration: 0 });
    }
    lastLayer.current = focusLayer;
  }, [custom, focusLayer, map]);
  useEffect(() => {
    map?.getSource<GeoJSONSource>("draft")?.setData(sketch);
  }, [map, sketch]);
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
      : mode === "buildings" && available
        ? heights
        : [];
  async function save() {
    if (!map || pending || saving) return;
    setSaving(true);
    const ratio = map.getPixelRatio();
    try {
      if (caption !== undefined && ratio < 2) {
        const canvas = map.getCanvas();
        const target = Math.min(2, Math.sqrt(7000000 / (canvas.clientWidth * canvas.clientHeight)));
        if (target > ratio) map.setPixelRatio(target);
      }
      const b = await mapImage(map, {
        title:
          (caption?.trim() ? `${caption.trim()} · ` : "") +
          title +
          " · " +
          styles[mode] +
          " · " +
          (scale.length && mode !== "buildings" ? "Цветовые диапазоны" : legends[mode]) +
          (custom.features.length ? " · с пользовательским слоем" : ""),
        layers: [],
        scale,
        palette: readPalette(),
        basemap: !!available,
        publication: caption !== undefined,
      });
      if (!host.current?.contains(map.getCanvas())) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = "FreightFlow-" + title + ".png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch {
      toast.error("Не удалось сохранить карту");
    } finally {
      if (host.current?.contains(map.getCanvas()) && map.getPixelRatio() !== ratio) map.setPixelRatio(ratio);
      setSaving(false);
    }
  }
  return (
    <div className={s.pane}>
      <div className={s.heading}>
        <strong>{title}</strong>
        <Button size="sm" isDisabled={!map || pending || saving} onPress={() => void save()}>
          {saving ? "Экспорт…" : "Скачать PNG"}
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
      {mode === "buildings" && !available && (
        <p className="notice notice-info">Для показа зданий в 3D требуется доступная подложка.</p>
      )}
      {mode === "buildings" && available && (
        <>
          <div className={s.angles}>
            <span className={s.hint}>Наклон</span>
            {[0, 30, 53, 60].map((angle) => (
              <Button
                key={angle}
                size="sm"
                isDisabled={!map}
                onPress={() => {
                  if (!map) return;
                  if (angle && map.getZoom() < detailZoom) map.jumpTo({ zoom: detailZoom });
                  map.easeTo({ pitch: angle, duration: motionAllowed() ? 220 : 0 });
                }}
              >
                {angle}°
              </Button>
            ))}
          </div>
          <span className={s.hint}>
            {legends.buildings} Нажмите на здание, чтобы узнать высоту. Поворот — правой кнопкой мыши или двумя
            пальцами.
          </span>
        </>
      )}
      <span className={s.credit}>{available ? "© OpenStreetMap · Protomaps" : "Подложка недоступна"}</span>
    </div>
  );
}
