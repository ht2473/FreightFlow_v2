import { LngLatBounds, Marker } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { basemapStyle } from "@/shared/map/basemap";
import { DEFAULT_VIEW, type MapLibreMap, mountMap, onStyleReady, unmountMap } from "@/shared/map/instance";
import { MapZoom } from "@/shared/ui/MapZoom";
import { useResolvedTheme } from "@/shared/useResolvedTheme";
import { type Board, clock, tripId } from "./dispatch";
import s from "./fleet.module.css";

export function DispatchMap({ board, day, path }: { board: Board; day?: string; path?: number[][] }) {
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const theme = useResolvedTheme();
  const [chosen, setChosen] = useState("");
  const style = useMemo(() => {
    const style = basemapStyle(theme);
    if (path && path.length > 1) {
      style.sources.dispatchRoute = {
        type: "geojson",
        data: { type: "Feature", geometry: { type: "LineString", coordinates: path }, properties: {} },
      };
      style.layers.push({
        id: "dispatch-route",
        type: "line",
        source: "dispatchRoute",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": theme === "dark" ? "#afa8ff" : "#5548cf", "line-width": 5 },
      });
    }
    return style;
  }, [theme, path]);
  const initialStyle = useRef(style);
  const markers = useRef(new Map<string, Marker>());
  const selected = board.orders.find((o) => !o.canceled && o.id === chosen);
  const trip = board.trips.find((t) => t.stops.includes(chosen));
  const vehicle = board.vehicles.find((v) => v.id === trip?.vehicleId);
  const truck = board.trips.find((t) => t.position && `truck:${tripId(t)}` === chosen);
  const warehouse = board.depots?.find((d) => d.id === chosen) ?? board.depot;
  useEffect(() => {
    if (!host.current) return;
    setMap(mountMap(host.current, { ...DEFAULT_VIEW, style: initialStyle.current }));
    const pins = markers.current;
    return () => {
      for (const marker of pins.values()) marker.remove();
      pins.clear();
      unmountMap();
    };
  }, []);
  useEffect(() => {
    if (map) return onStyleReady(map, () => map.setStyle(style, { diff: true }));
  }, [map, style]);
  const { depot, depots, orders, trips, vehicles } = board;
  useEffect(() => {
    if (!map || !path?.length) return;
    const bounds = new LngLatBounds();
    for (const [lon, lat] of path) if (lon != null && lat != null) bounds.extend([lon, lat]);
    if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 });
  }, [map, path]);
  useEffect(() => {
    if (!map || !depot) return;
    const pins = markers.current;
    const bounds = pins.size || path ? null : new LngLatBounds();
    const ids = new Set(trips.flatMap((t) => t.stops));
    const remaining = new Set(pins.keys());
    const points = path
      ? [path[0], path[path.length - 1]].flatMap((p, i) =>
          p && p[0] != null && p[1] != null
            ? [
                {
                  id: `route${i}`,
                  text: i ? "Б" : "А",
                  point: { lon: p[0], lat: p[1] },
                  label: i ? "Остановка" : "Отправление",
                  status: "depot",
                },
              ]
            : [],
        )
      : [
          ...[depot, ...(depots ?? [])].map((point, i) => ({
            id: i ? (depots?.[i - 1]?.id ?? "") : "",
            text: depots?.length ? `Склад ${i + 1}` : "Склад",
            label: point.label,
            point,
            status: "depot",
          })),
          ...trips.flatMap((t) =>
            t.position && !t.finished
              ? [
                  {
                    id: `truck:${tripId(t)}`,
                    text: `● ${vehicles.find((v) => v.id === t.vehicleId)?.name ?? "Машина"}`,
                    label: "Точка водителя",
                    point: t.position,
                    status: "truck",
                  },
                ]
              : [],
          ),
          ...orders
            .filter((o) => !o.canceled)
            .map((o) => ({
              id: o.id,
              text: o.number,
              label: o.point.label,
              point: o.point,
              status: o.delivered ? "done" : ids.has(o.id) ? "assigned" : "open",
            })),
        ];
    for (const p of points) {
      remaining.delete(p.id);
      const coords: [number, number] = [p.point.lon, p.point.lat];
      bounds?.extend(coords);
      let marker = pins.get(p.id);
      if (!marker) {
        const el = document.createElement(path ? "span" : "button");
        el.className = s.pin ?? "";
        if (el instanceof HTMLButtonElement) {
          el.type = "button";
          el.onclick = () => setChosen(p.id);
        } else el.style.cursor = "default";
        marker = new Marker({ element: el }).setLngLat(coords).addTo(map);
        pins.set(p.id, marker);
      } else {
        const prev = marker.getLngLat();
        if (prev.lng !== p.point.lon || prev.lat !== p.point.lat) marker.setLngLat(coords);
      }
      const el = marker.getElement();
      const label = `${p.text} · ${p.label}`;
      if (el.title !== label) el.title = label;
      if (el.textContent !== p.text) el.textContent = p.text;
      if (el.dataset.status !== p.status) el.dataset.status = p.status;
      if (el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
    }
    for (const id of remaining) {
      pins.get(id)?.remove();
      pins.delete(id);
    }
    // Фоновое обновление смены не должно сбивать выбранный диспетчером масштаб.
    if (bounds) map.fitBounds(bounds, { padding: 50, maxZoom: 14, duration: 0 });
  }, [map, depot, depots, orders, trips, vehicles, path]);
  return (
    <div className={s.stack}>
      {!path && (
        <p className={s.hint}>
          Нажмите номер заказа. Серый — без машины, фиолетовый — назначен, зелёный — доставлен. Синяя метка — последняя
          переданная водителем точка.
        </p>
      )}
      <div className={s.map}>
        <div className={s.host} ref={host} />
        <MapZoom map={map} />
      </div>
      {!path && (
        <div role="status">
          {truck?.position ? (
            <>
              Точка водителя · {vehicles.find((v) => v.id === truck.vehicleId)?.name} ·{" "}
              {day
                ? clock(truck.position.at, day)
                : new Date(truck.position.at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}{" "}
              МСК · ±{Math.ceil(truck.position.accuracy)} м
            </>
          ) : selected ? (
            <>
              <b>{selected.number}</b> · {selected.point.label} · до {selected.due} · {vehicle?.name ?? "Без машины"}
              {selected.delivered && " · Доставлен"}
            </>
          ) : (
            <>Склад · {warehouse?.label}</>
          )}
        </div>
      )}
    </div>
  );
}
