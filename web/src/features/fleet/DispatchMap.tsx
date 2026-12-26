import { LngLatBounds, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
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
  const stops = board.orders.filter((o) => !o.cancelled);
  const selected = stops.find((o) => o.id === chosen);
  const trip = board.trips.find((t) => t.stops.includes(chosen));
  const vehicle = board.vehicles.find((v) => v.id === trip?.vehicleId);
  useEffect(() => {
    if (!host.current) return;
    const m = mountMap(host.current, { ...DEFAULT_VIEW, style: basemapStyle(theme) });
    const stop = m && onStyleReady(m, () => m.setStyle(basemapStyle(theme)));
    setMap(m);
    return () => {
      stop?.();
      unmountMap();
    };
  }, [theme]);
  useEffect(() => {
    if (!map || !board.depot) return;
    const marks: Marker[] = [];
    const bounds = new LngLatBounds();
    const depot = board.depot;
    const ids = new Map(board.trips.flatMap((t) => t.stops.map((id) => [id, t.vehicleId] as const)));
    const points = [
      { id: "", text: "Склад", label: depot.label, point: depot, status: "depot" },
      ...board.orders
        .filter((o) => !o.cancelled)
        .map((o) => ({
          id: o.id,
          text: o.number,
          label: o.point.label,
          point: o.point,
          status: o.delivered ? "done" : ids.has(o.id) ? "assigned" : "open",
        })),
    ];
    for (const p of points) {
      const el = document.createElement("button");
      el.type = "button";
      el.textContent = p.text;
      el.className = s.pin ?? "";
      el.dataset.status = p.status;
      el.setAttribute("aria-label", `${p.text} · ${p.label}`);
      el.onclick = () => setChosen(p.id);
      const coords: [number, number] = [p.point.lon, p.point.lat];
      bounds.extend(coords);
      marks.push(new Marker({ element: el }).setLngLat(coords).addTo(map));
    }
    map.fitBounds(bounds, { padding: 50, maxZoom: 14, duration: 0 });
    return () => {
      for (const m of marks) m.remove();
    };
  }, [map, board]);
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
