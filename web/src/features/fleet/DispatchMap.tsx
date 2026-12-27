import { LngLatBounds, Marker } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { basemapStyle } from "@/shared/map/basemap";
import { DEFAULT_VIEW, type MapLibreMap, mountMap, onStyleReady, unmountMap } from "@/shared/map/instance";
import { MapZoom } from "@/shared/ui/MapZoom";
import { useResolvedTheme } from "@/shared/useResolvedTheme";
import type { Board } from "./dispatch";
import s from "./fleet.module.css";

export function DispatchMap({ board }: { board: Board }) {
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const theme = useResolvedTheme();
  const [chosen, setChosen] = useState("");
  const style = useMemo(() => basemapStyle(theme), [theme]);
  const initialStyle = useRef(style);
  const markers = useRef(new Map<string, Marker>());
  const selected = board.orders.find((o) => !o.canceled && o.id === chosen);
  const trip = board.trips.find((t) => t.stops.includes(chosen));
  const vehicle = board.vehicles.find((v) => v.id === trip?.vehicleId);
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
  const { depot, orders, trips } = board;
  useEffect(() => {
    if (!map || !depot) return;
    const pins = markers.current;
    const bounds = pins.size ? null : new LngLatBounds();
    const ids = new Set(trips.flatMap((t) => t.stops));
    const remaining = new Set(pins.keys());
    const points = [
      { id: "", text: "Склад", label: depot.label, point: depot, status: "depot" },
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
        const el = document.createElement("button");
        el.type = "button";
        el.className = s.pin ?? "";
        el.onclick = () => setChosen(p.id);
        marker = new Marker({ element: el }).setLngLat(coords).addTo(map);
        pins.set(p.id, marker);
      } else {
        const prev = marker.getLngLat();
        if (prev.lng !== p.point.lon || prev.lat !== p.point.lat) marker.setLngLat(coords);
      }
      const el = marker.getElement();
      const label = `${p.text} · ${p.label}`;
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
  }, [map, depot, orders, trips]);
  return (
    <div className={s.stack}>
      <p className={s.hint}>
        Нажмите номер заказа. Серый — без машины, фиолетовый — назначен, зелёный — доставлен. На карте отмечены адреса,
        местоположение машин не отслеживается.
      </p>
      <div className={s.map}>
        <div className={s.host} ref={host} />
        <MapZoom map={map} />
      </div>
      <div role="status">
        {selected ? (
          <>
            <b>{selected.number}</b> · {selected.point.label} · до {selected.due} · {vehicle?.name ?? "Без машины"}
            {selected.delivered && " · Доставлен"}
          </>
        ) : (
          <>Склад · {board.depot?.label}</>
        )}
      </div>
    </div>
  );
}
