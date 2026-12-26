import { useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import type { Feature, FeatureCollection, Point } from "geojson";
import {
  Crosshair,
  FolderPlus,
  Hourglass,
  ImageDown,
  Link2,
  LocateFixed,
  MapPinOff,
  MoreHorizontal,
  Scan,
  X,
} from "lucide-react";
import type { ExpressionSpecification, GeoJSONSource, MapGeoJSONFeature, Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import { Guard } from "@/app/Guard";
import { $api, type Schemas } from "@/shared/api/client";
import { num } from "@/shared/format";
import { basemapStyle } from "@/shared/map/basemap";
import {
  buildDataLayers,
  CLUSTER_UNTIL,
  codeOf,
  color,
  dayLabel,
  dayNumber,
  interactiveLayerIds,
  isClusterLayer,
  layerId,
  type MapLayer,
  type Palette,
  POINTS_SOURCE,
  readPalette,
  workDayFilter,
} from "@/shared/map/dataLayers";
import { DEFAULT_VIEW, mountMap, onStyleReady, unmountMap } from "@/shared/map/instance";
import { emptyStyle, fullStyle, useBasemapAvailable } from "@/shared/map/style";
import { motionAllowed } from "@/shared/motion";
import { useCloseCard, usePageState } from "@/shared/pageTrail";
import { Button, IconButton, Modal, menuItemClass, popoverClass } from "@/shared/ui";
import { MapPanel } from "@/shared/ui/MapPanel";
import { MapZoom } from "@/shared/ui/MapZoom";
import { Tabs } from "@/shared/ui/navigation";
import { Panorama } from "@/shared/ui/Scene";
import { toast } from "@/shared/ui/toast";
import { useResolvedTheme } from "@/shared/useResolvedTheme";
import { ViewsMenu } from "@/shared/ViewsMenu";
import { FacilityDrawer } from "../facilities/FacilityDrawer";
import { useAreas } from "./AreaHistory";
import { AreaSummary } from "./AreaSummary";
import { AreaTool, type DrawMode, type Drawn, distanceText, drawTools, isPolygon, lineLength } from "./AreaTool";
import { mapImage } from "./exportImage";
import { FeatureCard, type Selection } from "./FeatureCard";
import { LayersPanel } from "./LayersPanel";
import { Legend } from "./Legend";
import s from "./map.module.css";
import { m } from "./messages";
import { type ObjectItem, ObjectsPanel } from "./ObjectsPanel";
import {
  facilityFilters,
  formatCenter,
  hasFacilityFilter,
  layerStates,
  type MapSearch,
  matchesFacilityFilter,
  parseCenter,
  useOpacity,
  visibleLayers,
} from "./state";
import { WhatsHere } from "./WhatsHere";
import { WorkDate } from "./WorkDate";

export function MapPage() {
  return (
    <Guard permission="map.view">
      <MapWorkspace />
    </Guard>
  );
}

function MapWorkspace() {
  const areas = useAreas();
  const [manual, setManual] = useState<{ label: string; value: string } | null>(null);
  const [centerLabel, setCenterLabel] = useState("");
  const [compactTools, setCompactTools] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 600px), (max-height: 520px)");
    const sync = () => setCompactTools(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const search = useSearch({ from: "/map" });
  const navigate = useNavigate({ from: "/map" });
  const router = useRouter();
  const theme = useResolvedTheme();
  const catalogQuery = $api.useQuery("get", "/layers", {}, { staleTime: 60_000 });
  const basemap = useBasemapAvailable();
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const opacity = useOpacity((st) => st.opacity);

  const hostRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [waiting, setWaiting] = useState(true);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!map) return;
    const finish = () => {
      setWaiting(false);
      setSlow(false);
    };
    if (map.loaded()) {
      finish();
      return;
    }
    const timer = setTimeout(() => setSlow(true), 7000);
    const done = () => {
      clearTimeout(timer);
      finish();
    };
    map.once("idle", done);
    return () => {
      clearTimeout(timer);
      map.off("idle", done);
    };
  }, [map]);
  const [zoom, setZoom] = useState(search.z ?? DEFAULT_VIEW.zoom);
  const [tab, setTab] = usePageState("tab", "objects");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; title: string; subtitle: string } | null>(null);
  const [objects, setObjects] = useState<ObjectItem[]>([]);
  const [here, setHere] = usePageState<[number, number] | null>("here", null);
  // Шкала времени работ: смещение в днях от сегодняшнего дня.
  const [today, setToday] = useState(() => dayNumber(new Date()));
  useEffect(() => {
    // Открытая страница должна перейти на новый день и после сна устройства.
    const refresh = () => setToday(dayNumber(new Date()));
    const next = Date.parse(dayLabel(today + 1, "sv-SE") + "T00:00:00+03:00");
    const timer = window.setTimeout(refresh, Math.max(1, next - Date.now() + 100));
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [today]);
  const workOffset = search.day === undefined ? 0 : Math.min(183, Math.max(-730, search.day - today));
  const workDay = today + workOffset;
  const setWorkOffset = (days: number) =>
    void navigate({
      search: (prev: MapSearch) => ({ ...prev, day: days ? today + days : undefined }),
      replace: true,
    });
  // Рисование: режим инструмента, нарисованное, объект из сводки области.
  const [drawMode, setDrawMode] = useState<DrawMode | null>(null);
  const [drawn, setDrawn] = usePageState<Drawn | null>("drawn", null);
  const [mobileOpen, setMobileOpen] = usePageState("mobileOpen", false);
  const [listOrigin, setListOrigin] = usePageState("listOrigin", false);
  const closeCard = useCloseCard(
    () =>
      void navigate({ search: (prev: MapSearch) => ({ ...prev, open: undefined }), replace: true, resetScroll: false }),
  );
  useEffect(() => {
    if (!search.open) setSelection((prev) => (prev && facilityId(prev) ? null : prev));
  }, [search.open]);
  const drawing = useRef(false);
  drawing.current = drawMode !== null;
  // Замыкающий щелчок рисования не должен выбирать объект под ним.
  const drawnAt = useRef(0);

  const catalog = useMemo(() => catalogQuery.data?.layers ?? [], [catalogQuery.data]);
  const visible = useMemo(() => visibleLayers(catalog, search.l), [catalog, search.l]);
  // Цвета — из токенов действующей темы: к моменту отрисовки тема уже применена к документу,
  // поэтому палитра перечитывается при её смене.
  const palette = useMemo(() => {
    void theme;
    return readPalette();
  }, [theme]);

  // Точки объектов для кластеров на мелких масштабах.
  const pointsQuery = $api.useQuery("get", "/facilities/points", {}, { staleTime: 300_000 });
  const points = useMemo(() => (pointsQuery.data ? toPoints(pointsQuery.data) : undefined), [pointsQuery.data]);
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const searchRef = useRef(search);
  searchRef.current = search;

  // Стиль зависит только от фильтра реестра, а не от всего адреса: центр и масштаб меняются при
  // каждом сдвиге карты, и пересборка стиля на каждый сдвиг мешала бы рисованию.
  const { ft, fc, fm } = search;
  const data = useMemo(() => {
    const filters = { road_works: workDayFilter(workDay), ...facilityFilters({ ft, fc, fm }) };
    return buildDataLayers(catalog, layerStates(catalog, visible, opacity, filters), palette, undefined, points);
  }, [catalog, visible, opacity, palette, workDay, ft, fc, fm, points]);
  useEffect(() => {
    if (!map) return;
    const root = map.getContainer().parentElement?.parentElement;
    if (!root) return;
    // Жест над плавающими инструментами не должен масштабировать всю страницу.
    function wheel(e: WheelEvent) {
      if (
        !map ||
        !e.ctrlKey ||
        !e.cancelable ||
        e.defaultPrevented ||
        !(e.target instanceof Element) ||
        map.getContainer().contains(e.target) ||
        e.target.closest("input,textarea,select")
      )
        return;
      e.preventDefault();
      const box = map.getCanvas().getBoundingClientRect();
      const point = map.unproject([e.clientX - box.left, e.clientY - box.top]);
      map.zoomTo(map.getZoom() - Math.max(-1, Math.min(1, e.deltaY / 100)), { around: point, duration: 0 });
    }
    root.addEventListener("wheel", wheel, { passive: false });
    return () => root.removeEventListener("wheel", wheel);
  }, [map]);

  const style = useMemo(() => {
    if (basemap.data === undefined) {
      return null;
    }
    const base = basemap.data ? basemapStyle(theme) : emptyStyle(theme, palette);
    return fullStyle(
      base,
      catalog,
      data,
      drawnOverlay(drawn, palette, here ?? parseCenter(search.pin), here ? undefined : search.pt),
    );
  }, [basemap.data, theme, palette, catalog, data, drawn, here, search.pin, search.pt]);

  const interactive = useRef<string[]>([]);
  interactive.current = interactiveLayerIds(data.layers);
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;

  // Создание карты при первом стиле; один экземпляр на рабочее пространство. Вид из адреса
  // берётся один раз, дальнейшие изменения стиля и вида — в эффектах ниже.
  const initialView = useRef({
    center: parseCenter(search.c) ?? DEFAULT_VIEW.center,
    zoom: search.z ?? DEFAULT_VIEW.zoom,
  });
  const latestStyle = useRef(style);
  latestStyle.current = style;
  const ready = style !== null;
  useEffect(() => {
    const st = latestStyle.current;
    if (!ready || !hostRef.current || !st) {
      return;
    }
    setMap(mountMap(hostRef.current, { ...initialView.current, style: st }));
    return () => {
      unmountMap();
      setMap(null);
    };
  }, [ready]);

  useEffect(() => {
    if (!map || !style) {
      return;
    }
    return onStyleReady(map, () => map.setStyle(style, { diff: true }));
  }, [map, style]);

  // Возврат из карточки списка и переход «На карте» могут менять вид без перемонтирования.
  useEffect(() => {
    if (!map) return;
    const center = parseCenter(search.c) ?? DEFAULT_VIEW.center;
    const zoom = search.z ?? DEFAULT_VIEW.zoom;
    const current = map.getCenter();
    if (formatCenter(...center) !== formatCenter(current.lng, current.lat) || Math.abs(map.getZoom() - zoom) > 0.005) {
      map.jumpTo({ center, zoom });
    }
  }, [map, search.c, search.z]);

  // Вид карты — в адрес (без записи в историю).
  useEffect(() => {
    if (!map) {
      return;
    }
    const onMove = () => {
      // Конец движения может прийти уже после перехода на другую страницу (анимация не
      // закончилась) — тогда адрес не трогается, иначе переход отменился бы.
      if (router.state.location.pathname !== "/map") {
        return;
      }
      const c = map.getCenter();
      const z = Math.round(map.getZoom() * 100) / 100;
      setZoom(z);
      const view = searchRef.current;
      const center = parseCenter(view.c) ?? DEFAULT_VIEW.center;
      if (formatCenter(...center) === formatCenter(c.lng, c.lat) && (view.z ?? DEFAULT_VIEW.zoom) === z) return;
      void navigate({ search: (prev: MapSearch) => ({ ...prev, c: formatCenter(c.lng, c.lat), z }), replace: true });
    };
    map.on("moveend", onMove);
    return () => {
      map.off("moveend", onMove);
    };
  }, [map, navigate, router]);

  // Список объектов видимой области.
  useEffect(() => {
    if (!map) {
      return;
    }
    // Изменение подсветки тоже вызывает idle, но не меняет состав списка.
    let dirty = true;
    const markDirty = () => {
      dirty = true;
    };
    const collect = () => {
      if (!dirty) return;
      dirty = false;
      const id = layerId("facilities", "circle");
      if (!map.getLayer(id)) {
        setObjects([]);
        return;
      }
      // На мелких масштабах точки собраны в кластеры — список строится по самим точкам.
      const pts = pointsRef.current;
      if (pts && map.getZoom() < CLUSTER_UNTIL) {
        const b = map.getBounds();
        const items = pts.features
          .filter((f) => b.contains(f.geometry.coordinates as [number, number]))
          .filter((f) => matchesFacilityFilter(searchRef.current, f.properties ?? {}))
          .map((f) => toObject({ ...f, id: f.id, source: POINTS_SOURCE } as unknown as MapGeoJSONFeature));
        setObjects(items);
        return;
      }
      const seen = new Map<string, ObjectItem>();
      for (const f of map.queryRenderedFeatures({ layers: [id] })) {
        const key = String(f.id);
        if (!seen.has(key)) {
          seen.set(key, toObject(f));
        }
      }
      setObjects([...seen.values()].sort((a, b) => (b.area ?? 0) - (a.area ?? 0)));
    };
    map.on("moveend", markDirty);
    map.on("sourcedata", markDirty);
    map.on("styledata", markDirty);
    map.on("idle", collect);
    if (map.loaded()) collect();
    return () => {
      map.off("moveend", markDirty);
      map.off("sourcedata", markDirty);
      map.off("styledata", markDirty);
      map.off("idle", collect);
    };
  }, [map]);

  // Наведение и выбор.
  useEffect(() => {
    if (!map) {
      return;
    }
    let hovered: MapGeoJSONFeature | null = null;
    const setState = (f: MapGeoJSONFeature | null, state: Record<string, boolean>) => {
      if (f?.id !== undefined && f.source && map.getSource(f.source)) {
        map.setFeatureState({ source: f.source, sourceLayer: f.sourceLayer, id: f.id }, state);
      }
    };
    const pick = (point: { x: number; y: number }, includeBoundaries: boolean) => {
      const layers = interactive.current.filter((id) => map.getLayer(id));
      if (layers.length === 0) {
        return null;
      }
      const found = map.queryRenderedFeatures([point.x, point.y], { layers });
      return found.find((f) => includeBoundaries || codeOf(f.layer.id) !== "boundaries") ?? null;
    };
    let frame: number | undefined;
    let point: { x: number; y: number };
    const updateHover = () => {
      frame = undefined;
      if (drawing.current || map.isMoving()) return;
      const f = pick(point, false);
      if (!hovered && !f) return;
      if (
        !hovered ||
        !f ||
        f.id !== hovered.id ||
        f.source !== hovered.source ||
        f.sourceLayer !== hovered.sourceLayer
      ) {
        setState(hovered, { hover: false });
        hovered = f;
        setState(f, { hover: true });
        map.getCanvas().style.cursor = f ? "pointer" : "";
      }
      if (!f) {
        setHover(null);
        return;
      }
      if (isClusterLayer(f.layer.id)) {
        const n = Number((f.properties as Record<string, unknown>).point_count ?? 0);
        setHover({ x: point.x, y: point.y, title: `Объектов: ${num(n)}`, subtitle: "Щёлкните, чтобы приблизить" });
        return;
      }
      const layer = catalogRef.current.find((l) => l.code === codeOf(f.layer.id));
      setHover({ x: point.x, y: point.y, ...describeFeature(f, layer) });
    };
    const onMove = (e: { point: { x: number; y: number } }) => {
      if (drawing.current || map.isMoving()) return;
      point = e.point;
      frame ??= requestAnimationFrame(updateHover);
    };
    const onLeave = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      if (map.getCanvas().style.cursor === "pointer") map.getCanvas().style.cursor = "";
      setState(hovered, { hover: false });
      hovered = null;
      setHover(null);
    };
    const onClick = (e: { point: { x: number; y: number }; lngLat: { lng: number; lat: number } }) => {
      // Во время рисования щелчки — вершины, а не выбор объекта.
      if (drawing.current || Date.now() - drawnAt.current < 500) {
        return;
      }
      onLeave();
      setHere(null);
      setDrawn(null);
      const f = pick(e.point, true);
      // Кластер — приблизить до масштаба, где он распадается.
      if (f && isClusterLayer(f.layer.id)) {
        const src = map.getSource<GeoJSONSource>(POINTS_SOURCE);
        const clusterId = Number((f.properties as Record<string, unknown>).cluster_id);
        const center = f.geometry.type === "Point" ? (f.geometry.coordinates as [number, number]) : undefined;
        void src?.getClusterExpansionZoom(clusterId).then((z) =>
          map.easeTo({
            animate: motionAllowed(),
            center,
            zoom: z + 0.1,
            duration: 500,
          }),
        );
        return;
      }
      const layer = f ? catalogRef.current.find((l) => l.code === codeOf(f.layer.id)) : undefined;
      if (!f || !layer) {
        // Пустое место — «что здесь»: адрес и район по обратному геокодеру.
        setSelection(null);
        setHere([e.lngLat.lng, e.lngLat.lat]);
        return;
      }
      setHere(null);
      const picked: Selection = { layer, feature: f, lngLat: [e.lngLat.lng, e.lngLat.lat] };
      setSelection(picked);
      const open = facilityId(picked);
      if (open) {
        setListOrigin(false);
        void navigate({ search: (prev: MapSearch) => ({ ...prev, open }), resetScroll: false });
      }
    };
    map.on("mousemove", onMove);
    map.on("mouseout", onLeave);
    map.on("movestart", onLeave);
    map.on("click", onClick);
    return () => {
      map.off("mousemove", onMove);
      map.off("mouseout", onLeave);
      map.off("movestart", onLeave);
      onLeave();
      map.off("click", onClick);
    };
  }, [map, navigate, setListOrigin, setHere, setDrawn]);

  // Подсветка выбранного объекта.
  useEffect(() => {
    const f = selection?.feature;
    if (!map || !f || f.id === undefined || !map.getSource(f.source)) {
      return;
    }
    const target = { source: f.source, sourceLayer: f.sourceLayer, id: f.id };
    map.setFeatureState(target, { selected: true });
    return () => {
      if (map.getSource(f.source)) {
        map.setFeatureState(target, { selected: false });
      }
    };
  }, [map, selection]);

  const toggleLayer = (code: string, on: boolean) => {
    const next = new Set(visible);
    if (on) {
      next.add(code);
    } else {
      next.delete(code);
    }
    const l = catalog.filter((x) => next.has(x.code)).map((x) => x.code);
    void navigate({ search: (prev: MapSearch) => ({ ...prev, l: l.join(",") }), replace: true });
  };

  // Изображение карты с легендой и источниками.
  const [saving, setSaving] = useState(false);
  const saveImage = async () => {
    if (!map) {
      return;
    }
    setSaving(true);
    try {
      const layers = [...catalog]
        .reverse()
        .filter((l) => visible.has(l.code) && (opacity[l.code] ?? 1) > 0 && map.getZoom() >= l.minzoom);
      const blob = await mapImage(map, {
        title: `FreightFlow · Карта Москвы · ${dayLabel(today)}`,
        layers,
        workDate: layers.some((l) => l.code === "road_works") ? dayLabel(workDay) : undefined,
        palette,
        basemap: Boolean(basemap.data),
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `map-${dayLabel(today, "sv-SE")}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message === "map-not-ready"
          ? "Карта ещё загружается. Дождитесь отрисовки и повторите выгрузку."
          : "Не удалось сохранить изображение карты",
      );
    } finally {
      setSaving(false);
    }
  };

  const cardOpen = !!search.open || !!(selection && !facilityId(selection));
  const selectedPoint = useMemo<[number, number] | null>(() => {
    const f = search.open ? pointsQuery.data?.find((v) => v.id === search.open) : null;
    if (f) return [f.lon, f.lat];
    return selection?.lngLat ?? here ?? parseCenter(search.pin);
  }, [search.open, search.pin, selection, here, pointsQuery.data]);
  useEffect(() => {
    if (!map || !selectedPoint) return;
    const host = map.getContainer();
    const area = host.parentElement;
    let frame = 0;
    const reveal = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = host.getBoundingClientRect();
        const pt = map.project(selectedPoint);
        const x = box.left + pt.x,
          y = box.top + pt.y;
        let left = box.left + 36,
          right = box.right - 54,
          top = box.top + 26,
          bottom = box.bottom - 28;
        const occupied = [
          ...(area?.querySelectorAll<HTMLElement>("." + s.legend + ",." + s.here + ",." + s.workDate) ?? []),
        ];
        const drawer = cardOpen ? document.querySelector<HTMLElement>("[data-ff-drawer]") : null;
        if (drawer) occupied.push(drawer);
        let covered = x < left || x > right || y < top || y > bottom;
        for (const element of occupied) {
          const rect = element.getBoundingClientRect();
          if (!rect.width || !rect.height) continue;
          if (x > rect.left - 16 && x < rect.right + 16 && y > rect.top - 16 && y < rect.bottom + 16) covered = true;
          if (element === drawer) {
            if (rect.width >= window.innerWidth - 1) bottom = Math.min(bottom, rect.top - 20);
            else right = Math.min(right, rect.left - 20);
          } else if (rect.top > box.top + box.height * 0.32) bottom = Math.min(bottom, rect.top - 12);
          else if (rect.bottom < box.top + box.height * 0.5) top = Math.max(top, rect.bottom + 12);
          else if (rect.left < box.left + 20) left = Math.max(left, rect.right + 14);
          else right = Math.min(right, rect.left - 14);
        }
        if (!covered || right <= left || bottom <= top) return;
        const target = map.unproject([
          pt.x + box.width / 2 - ((left + right) / 2 - box.left),
          pt.y + box.height / 2 - ((top + bottom) / 2 - box.top),
        ]);
        map.easeTo({
          center: target,
          animate: motionAllowed(),
          duration: 180,
        });
      });
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(host);
    const handle = window.setTimeout(() => {
      for (const node of document.querySelectorAll("[data-ff-drawer],." + s.legend + ",." + s.here))
        observer.observe(node);
      reveal();
    }, 185);
    return () => {
      window.clearTimeout(handle);
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [map, cardOpen, selectedPoint]);
  useEffect(() => {
    if (!map || !drawn || drawn.geometry.type !== "Polygon") return;
    const ring = drawn.geometry.coordinates[0];
    if (!ring?.length) return;
    const x = ring.map((p) => p[0] ?? 0),
      y = ring.map((p) => p[1] ?? 0);
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const bottom = w <= 900 && h > 425 ? Math.ceil(h * 0.53) + 44 : 48;
    const right = bottom === 48 ? Math.min(440, Math.round(w * 0.57)) : 68;
    if (w > right + 85 && h > bottom + 62)
      map.fitBounds(
        [
          [Math.min(...x), Math.min(...y)],
          [Math.max(...x), Math.max(...y)],
        ],
        {
          animate: motionAllowed(),
          padding: { left: 44, top: 26, right, bottom },
          duration: 320,
          maxZoom: 17,
        },
      );
  }, [drawn, map]);
  const clearTools = () => {
    setHere(null);
    setHover(null);
    setDrawn(null);
    setDrawMode(null);
  };
  useEffect(() => {
    if (!here && !drawn) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[role="dialog"],[role="menu"]')) {
        setHere(null);
        setDrawn(null);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [here, drawn, setHere, setDrawn]);
  const focusObject = (o: ObjectItem) => {
    clearTools();
    if (!map) {
      return;
    }
    const layer = catalog.find((l) => l.code === "facilities");
    if (layer) {
      const picked = { layer, feature: o.feature, lngLat: o.lngLat };
      const open = facilityId(picked);
      setListOrigin(true);
      setSelection(picked);
      const z = Math.max(map.getZoom(), 14);
      void navigate({
        search: (prev: MapSearch) => ({ ...prev, c: formatCenter(...o.lngLat), z, open }),
        resetScroll: false,
      });
    }
  };

  return (
    <div className={s.workspace} data-map-card={cardOpen}>
      <Modal
        isOpen={!!manual}
        onOpenChange={(v) => {
          if (!v) setManual(null);
        }}
        title={manual?.label ?? ""}
        description="Браузер заблокировал копирование. Выделите текст и скопируйте вручную."
      >
        <textarea
          readOnly
          aria-label={manual?.label}
          className={s.copyText}
          value={manual?.value ?? ""}
          onFocus={(e) => e.currentTarget.select()}
        />
      </Modal>
      <MapPanel
        className={s.panel}
        label={m.panelTabs}
        layers
        mobileOpen={mobileOpen && !cardOpen}
        onMobileChange={setMobileOpen}
      >
        <div className={s.viewsRow}>
          {hasFacilityFilter(search) && (
            <span className={s.registryChip}>
              Объекты — по фильтру реестра
              <button
                type="button"
                aria-label="Снять фильтр реестра"
                onClick={() =>
                  void navigate({
                    search: (prev: MapSearch) => ({ ...prev, ft: undefined, fc: undefined, fm: undefined }),
                    replace: true,
                  })
                }
              >
                <X size={12} aria-hidden />
              </button>
            </span>
          )}
          <ViewsMenu
            page="map"
            params={{
              c: search.c,
              z: search.z,
              l: search.l,
              day: search.day,
              ft: search.ft,
              fc: search.fc,
              fm: search.fm,
            }}
            onApply={(p) => {
              clearTools();
              const c = parseCenter(typeof p.c === "string" ? p.c : undefined);
              const z = typeof p.z === "number" ? p.z : undefined;
              if (map && c) {
                map.jumpTo({ center: c, zoom: z ?? map.getZoom() });
              }
              void navigate({
                search: {
                  c: typeof p.c === "string" ? p.c : undefined,
                  z,
                  day: typeof p.day === "number" ? p.day : undefined,
                  l: typeof p.l === "string" ? p.l : undefined,
                  ft: typeof p.ft === "string" ? p.ft : undefined,
                  fc: typeof p.fc === "number" ? p.fc : undefined,
                  fm: typeof p.fm === "number" ? p.fm : undefined,
                },
                replace: true,
              });
            }}
          />
        </div>
        <Tabs
          label={m.panelTabs}
          selected={tab}
          onChange={setTab}
          items={[
            {
              id: "objects",
              title: m.tabObjects,
              content: (
                <>
                  {" "}
                  <Panorama compact kind="pinboard" />{" "}
                  <ObjectsPanel
                    items={objects}
                    layerOn={visible.has("facilities")}
                    zoom={zoom}
                    selectedId={search.open}
                    onSelect={focusObject}
                  />
                </>
              ),
            },
            {
              id: "layers",
              title: m.tabLayers,
              content: (
                <>
                  {" "}
                  <Panorama compact kind="layers" />{" "}
                  <LayersPanel
                    catalog={catalogQuery.data}
                    isError={catalogQuery.isError}
                    visible={visible}
                    zoom={zoom}
                    onToggle={toggleLayer}
                  />
                </>
              ),
            },
          ]}
        />
      </MapPanel>
      <section className={s.mapArea} data-busy={!!(drawMode || drawn || here)} aria-label={m.mapLabel}>
        <div ref={hostRef} className={s.mapHost} data-map-surface />
        {waiting && basemap.data !== false && (
          <div className={s.progress} role="status">
            {slow ? "Карта загружается дольше обычного" : "Загрузка карты…"}
          </div>
        )}
        {basemap.data === false && !noticeDismissed && !drawMode && !drawn && !here && (
          <div className={`${s.float} ${s.notice}`} role="status">
            <div className={s.noticeHead}>
              <b>{m.noBasemap}</b>
              <IconButton label="Скрыть сообщение о подложке" onPress={() => setNoticeDismissed(true)}>
                <X size={16} aria-hidden />
              </IconButton>
            </div>
            <span>{m.noBasemapHint}</span>
            <Button size="sm" isDisabled={basemap.isFetching} onPress={() => void basemap.refetch()}>
              Повторить загрузку
            </Button>
          </div>
        )}
        {visible.has("road_works") && <WorkDate day={dayLabel(workDay)} offset={workOffset} onChange={setWorkOffset} />}
        <div className={s.rail} data-drawing={!!drawMode}>
          <MapZoom map={map} className={s.zoom} />
          {(!compactTools || drawMode) && (
            <AreaTool
              map={map}
              mode={drawMode}
              onMode={(m) => {
                clearTools();
                setDrawMode(m);
              }}
              onDrawn={(d) => {
                drawnAt.current = Date.now();
                setDrawMode(null);
                if (d.geometry.type === "Point") {
                  setHere(d.geometry.coordinates as [number, number]);
                  return;
                }
                setDrawn(d);
              }}
            />
          )}
          <div className={`${s.float} ${s.exportTool}`}>
            <IconButton
              label="Сохранить изображение карты"
              onPress={() => void saveImage()}
              isDisabled={!!drawMode || saving || !map || !catalogQuery.data || pointsQuery.isPending}
            >
              {saving ? <Hourglass size={17} /> : <ImageDown size={17} />}
            </IconButton>
            <MenuTrigger
              onOpenChange={(open) => {
                if (open && map) {
                  const c = map.getCenter();
                  setCenterLabel(c.lat.toFixed(5) + ", " + c.lng.toFixed(5));
                }
              }}
            >
              <IconButton label="Действия с картой" isDisabled={!map}>
                <MoreHorizontal size={17} />
              </IconButton>
              <Popover className={`${popoverClass} ${s.mapMenu}`} placement="left top" containerPadding={10}>
                <Menu
                  aria-label="Действия с картой"
                  onAction={(key) => {
                    if (!map) return;
                    const area = areas.items.find((v) => v.id === key);
                    if (area) {
                      clearTools();
                      setDrawMode(null);
                      setDrawn({ mode: "area", geometry: { type: "Polygon", coordinates: [area.ring] } });
                      return;
                    }
                    const tool = drawTools.find((t) => t.mode === key);
                    if (tool) {
                      clearTools();
                      setDrawMode(tool.mode);
                      return;
                    }
                    if (key === "removePin" || key === "reset") {
                      clearTools();
                      if (search.pin)
                        void navigate({
                          search: (prev: MapSearch) => ({ ...prev, pin: undefined, pt: undefined }),
                          replace: true,
                        });
                      if (key === "removePin") return;
                      map.easeTo({
                        animate: motionAllowed(),
                        ...DEFAULT_VIEW,
                        duration: 350,
                      });
                      return;
                    }
                    const c = map.getCenter();
                    const url = new URL(location.href);
                    url.searchParams.delete("open");
                    url.searchParams.delete("background");
                    url.searchParams.delete("archive");
                    if (here) {
                      url.searchParams.set("pin", formatCenter(...here));
                      url.searchParams.delete("pt");
                    }
                    url.searchParams.set("c", formatCenter(c.lng, c.lat));
                    url.searchParams.set("z", map.getZoom().toFixed(2));
                    if (key === "project") {
                      void router.navigate({ to: "/workspaces", search: { resource: url.pathname + url.search } });
                      return;
                    }
                    const text = key === "coords" ? c.lat.toFixed(5) + ", " + c.lng.toFixed(5) : url.href;
                    const fallback = () =>
                      setManual({ label: key === "coords" ? "Координаты центра" : "Ссылка на карту", value: text });
                    if (!navigator.clipboard) {
                      fallback();
                      return;
                    }
                    void navigator.clipboard
                      .writeText(text)
                      .then(
                        () =>
                          toast.success(
                            key === "coords" ? "Координаты центра скопированы" : "Ссылка на карту скопирована",
                          ),
                        fallback,
                      );
                  }}
                >
                  {compactTools &&
                    drawTools.map(({ mode, label, icon: Icon }) => (
                      <MenuItem key={mode} id={mode} textValue={label} className={menuItemClass}>
                        <Icon aria-hidden size={16} />
                        {label}
                      </MenuItem>
                    ))}
                  {(here || search.pin) && (
                    <MenuItem id="removePin" textValue="Убрать метку" className={menuItemClass}>
                      <MapPinOff size={16} aria-hidden />
                      <span>Убрать метку</span>
                    </MenuItem>
                  )}
                  {areas.items.map((a) => (
                    <MenuItem key={a.id} id={a.id} className={menuItemClass}>
                      <Scan size={16} aria-hidden /> <span>Область · {a.name}</span>
                    </MenuItem>
                  ))}
                  <MenuItem id="reset" textValue="Вернуть общий вид Москвы" className={menuItemClass}>
                    <LocateFixed size={16} aria-hidden />
                    <span>Вернуть общий вид Москвы</span>
                  </MenuItem>
                  <MenuItem id="project" textValue="Добавить карту в проект" className={menuItemClass}>
                    <FolderPlus size={16} aria-hidden />
                    <span>Добавить карту в проект</span>
                  </MenuItem>
                  <MenuItem id="link" textValue="Скопировать ссылку на карту" className={menuItemClass}>
                    <Link2 size={16} aria-hidden />
                    <span>Скопировать ссылку на карту</span>
                  </MenuItem>
                  <MenuItem id="coords" textValue="Скопировать координаты центра" className={menuItemClass}>
                    <Crosshair size={16} aria-hidden />
                    <span>
                      Скопировать координаты центра<small>{centerLabel}</small>
                    </span>
                  </MenuItem>
                </Menu>
              </Popover>
            </MenuTrigger>
          </div>
        </div>
        {drawn && drawn.mode === "measure" && drawn.geometry.type === "LineString" && (
          <div className={`${s.float} ${s.measure}`} role="status">
            Расстояние: {distanceText(lineLength(drawn.geometry.coordinates))}
            <IconButton label="Убрать измерение" onPress={() => setDrawn(null)}>
              <X size={14} />
            </IconButton>
          </div>
        )}
        {drawn && drawn.mode === "area" && isPolygon(drawn.geometry) && (
          <AreaSummary
            areas={areas}
            key={JSON.stringify(drawn.geometry.coordinates)}
            polygon={drawn.geometry}
            onOpen={(open) => {
              setListOrigin(false);
              void navigate({ search: (prev: MapSearch) => ({ ...prev, open }), resetScroll: false });
            }}
            onClose={() => setDrawn(null)}
          />
        )}
        {!cardOpen && <Legend catalog={catalog} visible={visible} palette={palette} />}
        <div className={s.attribution}>
          {basemap.data && (
            <>
              <a href="https://protomaps.com" target="_blank" rel="noopener noreferrer">
                Protomaps
              </a>{" "}
              ·{" "}
            </>
          )}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
            © участники OpenStreetMap
          </a>
          {" · "}
          <a href="https://maplibre.org" target="_blank" rel="noopener noreferrer">
            MapLibre
          </a>
        </div>
        {here && <WhatsHere point={here} onClose={() => setHere(null)} />}
        {hover && !drawMode && !here && !drawn && (
          <div
            className={s.hoverTip}
            style={{
              left: Math.max(8, Math.min(hover.x + 14, (hostRef.current?.clientWidth ?? 0) - 336)),
              top: Math.max(8, hover.y > (hostRef.current?.clientHeight ?? 0) - 110 ? hover.y - 95 : hover.y + 14),
            }}
            aria-hidden
          >
            <b>{hover.title}</b>
            <span>{hover.subtitle}</span>
          </div>
        )}
      </section>
      {search.open ? (
        <FacilityDrawer
          id={search.open}
          onClose={closeCard}
          onBack={closeCard}
          backLabel={listOrigin ? "К списку объектов" : drawn ? "К выбранной области" : "К карте"}
        />
      ) : (
        selection && !facilityId(selection) && <FeatureCard selection={selection} onClose={() => setSelection(null)} />
      )}
    </div>
  );
}

function toObject(f: MapGeoJSONFeature): ObjectItem {
  const p = f.properties as Record<string, unknown>;
  const coords = f.geometry.type === "Point" ? (f.geometry.coordinates as [number, number]) : DEFAULT_VIEW.center;
  return {
    id: f.id,
    name: typeof p.name === "string" ? p.name : undefined,
    address: typeof p.address === "string" ? p.address : undefined,
    type: String(p.type ?? ""),
    area: typeof p.area === "number" ? p.area : undefined,
    lngLat: coords,
    feature: f,
  };
}

/** Подпись объекта для подсказки: название или вид, ниже — слой. */
function describeFeature(f: MapGeoJSONFeature, layer: MapLayer | undefined): { title: string; subtitle: string } {
  const p = f.properties as Record<string, unknown>;
  const enumProp = layer?.properties.find((x) => x.kind === "enum" && p[x.name] !== undefined);
  const enumLabel = enumProp ? enumProp.labels?.[String(p[enumProp.name])] : undefined;
  const label = typeof p.name === "string" && p.name ? p.name : typeof p.address === "string" ? p.address : undefined;
  const name = label ?? enumLabel ?? layer?.title ?? "";
  return { title: name, subtitle: layer?.title ?? "" };
}

/** Объект реестра под выбранным элементом карты — карточка та же, что в реестре. */
function facilityId(sel: Selection): string | undefined {
  const id = (sel.feature.properties as Record<string, unknown>).id;
  return (sel.layer.code === "facilities" || sel.layer.code === "facility_areas") && typeof id === "string"
    ? id
    : undefined;
}

/** Точки объектов — GeoJSON со свойствами тех же имён, что в тайлах слоя (для общего отбора). */
function toPoints(list: Schemas["FacilityPoint"][]): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: list.map(
      (p): Feature<Point> => ({
        type: "Feature",
        id: p.id,
        geometry: { type: "Point", coordinates: [p.lon, p.lat] },
        properties: {
          id: p.id,
          type: p.type,
          name: p.name,
          area: p.area,
          confidence: p.confidence,
          mkad_min: p.mkadMin,
        },
      }),
    ),
  };
}

/** Нарисованное и метка найденного места — слоями страницы поверх данных. */
function drawnOverlay(d: Drawn | null, p: Palette, pin: [number, number] | null, pinLabel: string | undefined) {
  const data = {
    type: "FeatureCollection" as const,
    features: d ? [{ type: "Feature" as const, properties: {}, geometry: d.geometry }] : [],
  };
  const pins = {
    type: "FeatureCollection" as const,
    features: pin
      ? [
          {
            type: "Feature" as const,
            properties: { label: pinLabel ?? "" },
            geometry: { type: "Point" as const, coordinates: pin },
          },
        ]
      : [],
  };
  return {
    sources: {
      "draw:result": { type: "geojson" as const, data },
      "search:pin": { type: "geojson" as const, data: pins },
    },
    layers: [
      {
        id: "draw:fill",
        type: "fill" as const,
        source: "draw:result",
        filter: ["==", ["geometry-type"], "Polygon"] as ExpressionSpecification,
        paint: { "fill-color": color(p, "acc"), "fill-opacity": 0.1 },
      },
      {
        id: "draw:line",
        type: "line" as const,
        source: "draw:result",
        paint: { "line-color": color(p, "acc"), "line-width": 2, "line-dasharray": [2, 1] },
      },
      {
        id: "search:pin",
        type: "circle" as const,
        source: "search:pin",
        paint: {
          "circle-radius": 8,
          "circle-color": color(p, "crit"),
          "circle-stroke-color": color(p, "panel"),
          "circle-stroke-width": 3,
        },
      },
      {
        id: "search:pin-label",
        type: "symbol" as const,
        source: "search:pin",
        layout: {
          "text-field": ["get", "label"] as ExpressionSpecification,
          "text-font": ["Noto Sans Medium"],
          "text-size": 13,
          "text-offset": [0, 1.4] as [number, number],
          "text-anchor": "top" as const,
          "text-max-width": 16,
        },
        paint: { "text-color": color(p, "tx"), "text-halo-color": color(p, "panel"), "text-halo-width": 1.5 },
      },
    ],
  };
}
