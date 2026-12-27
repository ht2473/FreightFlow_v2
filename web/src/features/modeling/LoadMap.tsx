import type { FeatureCollection } from "geojson";
import type { Map as MapLibreMap, MapMouseEvent, StyleSpecification } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { basemapStyle } from "@/shared/map/basemap";
import { color, readPalette } from "@/shared/map/dataLayers";
import { featureHover } from "@/shared/map/featureHover";
import { DEFAULT_VIEW, mountMap, onStyleReady, unmountMap } from "@/shared/map/instance";
import { emptyStyle, useBasemapAvailable } from "@/shared/map/style";
import { MapZoom } from "@/shared/ui/MapZoom";
import { useResolvedTheme } from "@/shared/useResolvedTheme";
import type { Link, Network, Run } from "./model";
import s from "./modeling.module.css";

export function LoadMap({
  net,
  links,
  run,
  capacity,
  index,
  focus,
  pick,
}: {
  net: Network;
  links: Link[];
  run: Run | undefined;
  capacity: number;
  index: number;
  focus: { point: Link["point"] | null } | undefined;
  pick: (i: number) => void;
}) {
  const theme = useResolvedTheme(),
    base = useBasemapAvailable();
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const style = useMemo<StyleSpecification | null>(() => {
    if (base.data === undefined) return null;
    const palette = readPalette(),
      bg = base.data ? basemapStyle(theme) : emptyStyle(theme, palette);
    const lines: FeatureCollection = {
      type: "FeatureCollection",
      features: links.map((l, i) => {
        const load = (run?.flow[i] ?? 0) / (capacity * (l.lanes || 1));
        return {
          type: "Feature" as const,
          geometry: { type: "LineString" as const, coordinates: l.line },
          properties: { i, load, closed: !Number.isFinite(l.minutes), proposed: l.id === 0 },
        };
      }),
    };
    const hubs: FeatureCollection = {
      type: "FeatureCollection",
      features: net.zones.map((z) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: z.point },
        properties: { name: z.name },
      })),
    };
    return {
      ...bg,
      sources: { ...bg.sources, flow: { type: "geojson", data: lines }, hubs: { type: "geojson", data: hubs } },
      layers: [
        ...bg.layers,
        {
          id: "corridors",
          type: "line",
          source: "flow",
          layout: { "line-sort-key": ["get", "load"] },
          paint: {
            "line-color": [
              "case",
              ["get", "closed"],
              color(palette, "tx"),
              ["get", "proposed"],
              color(palette, "cat3"),
              [
                "step",
                ["get", "load"],
                color(palette, run ? "n9" : "acc"),
                0.0000001,
                color(palette, "acc"),
                0.8,
                color(palette, "cat5"),
                1,
                color(palette, "crit"),
              ],
            ],
            "line-offset": ["interpolate", ["linear"], ["zoom"], 9, 0, 14, 3],
            "line-width": [
              "case",
              ["get", "closed"],
              4,
              ["get", "proposed"],
              4,
              ["step", ["get", "load"], run ? 1.5 : 2, 0.0000001, 2.5, 0.8, 4, 1, 5],
            ],
          },
        },
        {
          id: "selected-link",
          type: "line",
          source: "flow",
          filter: ["==", ["get", "i"], -1],
          paint: { "line-color": color(palette, "info"), "line-width": 8, "line-opacity": 0.8 },
        },
        {
          id: "centres",
          type: "circle",
          source: "hubs",
          paint: {
            "circle-radius": 5,
            "circle-color": color(palette, "panel"),
            "circle-stroke-width": 2,
            "circle-stroke-color": color(palette, "acc"),
          },
        },
        {
          id: "centre-labels",
          type: "symbol",
          source: "hubs",
          layout: {
            "text-field": ["get", "name"],
            "text-size": 12,
            "text-font": ["Noto Sans Regular"],
            "text-offset": [0, 1.3],
          },
          paint: {
            "text-color": color(palette, "tx"),
            "text-halo-color": color(palette, "panel"),
            "text-halo-width": 2,
          },
        },
      ],
    };
  }, [base.data, theme, links, net, run, capacity]);
  const latest = useRef(style);
  latest.current = style;
  const ready = !!style;
  useEffect(() => {
    if (!host.current || !latest.current || !ready) return;
    setMap(mountMap(host.current, { center: DEFAULT_VIEW.center, zoom: 8.6, style: latest.current }));
    return () => {
      unmountMap();
      setMap(null);
    };
  }, [ready]);
  useEffect(() => {
    if (map && style) return onStyleReady(map, () => map.setStyle(style, { diff: true }));
  }, [style, map]);
  useEffect(() => {
    if (!map) return;
    const corridor = (e: MapMouseEvent) => {
      if (!map.getLayer("corridors")) return;
      const { x, y } = e.point;
      const feature = map.queryRenderedFeatures(
        [
          [x - 4, y - 4],
          [x + 4, y + 4],
        ],
        { layers: ["corridors"] },
      )[0];
      return feature;
    };
    const stop = featureHover(map, (e) => !!corridor(e));
    const click = (e: MapMouseEvent) => {
      const feature = corridor(e);
      if (feature) pick(Number(feature.properties.i));
    };
    map.on("click", click);
    return () => {
      stop();
      map.off("click", click);
    };
  }, [map, pick]);
  useEffect(() => {
    if (!map || !style) return;
    const highlight = () => {
      if (map.getLayer("selected-link")) map.setFilter("selected-link", ["==", ["get", "i"], index]);
    };
    highlight();
    map.on("style.load", highlight);
    return () => {
      map.off("style.load", highlight);
    };
  }, [map, style, index]);
  useEffect(() => {
    if (!map || !focus) return;
    map.jumpTo({ center: focus.point ?? DEFAULT_VIEW.center, zoom: focus.point ? Math.max(map.getZoom(), 13) : 8.6 });
  }, [map, focus]);
  return (
    <>
      <div className={s.map}>
        <div ref={host} className={s.host} />
        <MapZoom map={map} />
      </div>
      <div className={s.legend}>
        {run && (
          <>
            <span style={{ borderColor: "var(--acc)" }}>До 80 %</span>
            <span style={{ borderColor: "var(--cat5)" }}>80–100 %</span>
            <span style={{ borderColor: "var(--crit)" }}>От 100 %</span>
            <span style={{ borderColor: "var(--cat3)" }}>Проект</span>
            <span style={{ borderColor: "var(--tx)" }}>Закрыто</span>
          </>
        )}
        <span>© OpenStreetMap contributors</span>
      </div>
    </>
  );
}
