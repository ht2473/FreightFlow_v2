import { useSearch } from "@tanstack/react-router";
import type { FeatureCollection } from "geojson";
import { ChevronLeft, ChevronRight, FolderPlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Guard } from "@/app/Guard";
import type { MapLibreMap } from "@/shared/map/instance";
import { motionAllowed } from "@/shared/motion";
import { dayLabel, type Observation, useDates, useSnapshot } from "@/shared/registry";
import { Button, Checkbox, PageHeader, Section, Select, Skeleton } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import { ShareView } from "../workspaces/ShareView";
import { AtlasMap } from "./AtlasMap";
import s from "./atlas.module.css";
import { bounds, readLayer, type Zone, zoneGeometry } from "./layers";
import { SketchEditor } from "./SketchEditor";
import { type Draft, draftFeatures, fromFeature, putVertex, type Sketch, shapeFeature } from "./sketch";
import { type AtlasMode, type AtlasSearch, atlasLink, cameraOf, readZone, styles } from "./view";

export function AtlasPage() {
  const initial = useSearch({ from: "/cartography" });
  return (
    <Guard permission="map.view">
      <Studio key={JSON.stringify(initial)} initial={initial} />
    </Guard>
  );
}

const options = Object.entries(styles).map(([id, label]) => ({ id, label }));
type Custom = { name: string; data: FeatureCollection; visible: boolean };
function points(rows?: Observation[], zone?: Zone): FeatureCollection {
  const matches =
    rows?.filter(
      (row) =>
        !zone || (row.lon >= zone[0][0] && row.lon <= zone[1][0] && row.lat >= zone[0][1] && row.lat <= zone[1][1]),
    ) ?? [];
  return {
    type: "FeatureCollection",
    features: matches.map(({ lon, lat, ...properties }) => ({
      type: "Feature",
      properties,
      geometry: { type: "Point", coordinates: [lon, lat] },
    })),
  };
}
function Studio({ initial }: { initial: AtlasSearch }) {
  const [share, setShare] = useState<string>();
  const camera = cameraOf(initial);
  const dates = useDates();
  const days = dates.data ?? [];
  const [left, setLeft] = useState(initial.day ?? "");
  const [right, setRight] = useState(initial.other ?? "");
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState("1600");
  const [draft, setDraft] = useState<Draft>();
  const [shapes, setShapes] = useState<Sketch[]>([]);
  const [caption, setCaption] = useState("");
  const [publication, setPublication] = useState(false);
  const editor = useRef<HTMLDivElement>(null);
  const [compare, setCompare] = useState(Boolean(initial.compare));
  const [mode, setMode] = useState<AtlasMode>(initial.mode ?? "points");
  const [second, setSecond] = useState<AtlasMode>(initial.compare ?? "heat");
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [layers, setLayers] = useState<Custom[]>([]);
  const [zone, setZone] = useState<Zone | undefined>(() => readZone(initial.zone));
  const [drawing, draw] = useState(false);
  const [corner, setCorner] = useState<[number, number]>();
  const root = useRef<HTMLDivElement>(null);
  const [presenting, setPresenting] = useState(false);
  const [settings, setSettings] = useState(false);
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    let active = false;
    let fade: Animation | undefined;
    function change() {
      const current = document.fullscreenElement === node;
      if (current === active) return;
      active = current;
      setPresenting(current);
      setSettings(false);
      fade?.cancel();
      if (motionAllowed())
        fade = node?.animate([{ opacity: 0.72 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
    }
    document.addEventListener("fullscreenchange", change);
    return () => {
      fade?.cancel();
      document.removeEventListener("fullscreenchange", change);
    };
  }, []);
  const a = left || days.at(-1),
    b = right || days[0];
  const one = useSnapshot(a),
    two = useSnapshot(compare ? b : undefined);
  const first = useMemo(() => points(one.data, zone), [one.data, zone]);
  const last = useMemo(() => points(two.data, zone), [two.data, zone]);
  const imported = useMemo<FeatureCollection>(
    () => ({ type: "FeatureCollection", features: layers.flatMap((l) => (l.visible ? l.data.features : [])) }),
    [layers],
  );
  const editingIndex = draft?.index;
  const custom = useMemo<FeatureCollection>(
    () => ({
      type: "FeatureCollection",
      features: [...imported.features, ...shapes.filter((_, i) => i !== editingIndex).map(shapeFeature)],
    }),
    [imported, shapes, editingIndex],
  );
  const sketch = useMemo(() => draftFeatures(draft), [draft]);
  const onPoint = draft ? (p: [number, number]) => setDraft(putVertex(draft, p)) : drawing ? select : undefined;
  const cursor = a ? days.indexOf(a) : -1;
  const step = (index: number) => {
    play(false);
    if (days[index]) setLeft(days[index]);
  };
  useEffect(() => {
    if (!playing || !a || one.isFetching) return;
    const next = dates.data?.[(dates.data?.indexOf(a) ?? -1) + 1];
    const id = window.setTimeout(() => {
      if (next && !one.isError) setLeft(next);
      else play(false);
    }, Number(speed));
    return () => clearTimeout(id);
  }, [a, playing, dates.data, one.isFetching, one.isError, speed]);
  async function add(file: File) {
    try {
      if (file.size > 3000000 || layers.length >= 5 || layers.some((l) => l.name === file.name)) {
        toast.error("До пяти файлов с разными именами, каждый до 3 МБ");
        return;
      }
      const data = readLayer(file.name, await file.text());
      const [[w, south], [e, n]] = bounds(data);
      if (w < 36.3 || e > 39 || south < 54.9 || n > 56.55) {
        toast.error("Слой выходит за пределы карты Московской агломерации");
        return;
      }
      setLayers((prev) => [...prev, { name: file.name, data, visible: true }]);
    } catch {
      toast.error("Проверьте геометрию, формат и координаты WGS 84. До 10 000 объектов на слой.");
    }
  }
  function select(p: [number, number]) {
    if (!corner) {
      setCorner(p);
      return;
    }
    if (corner[0] === p[0] || corner[1] === p[1]) return;
    setZone([
      [Math.min(corner[0], p[0]), Math.min(corner[1], p[1])],
      [Math.max(corner[0], p[0]), Math.max(corner[1], p[1])],
    ]);
    draw(false);
    setCorner(undefined);
  }
  const missing = dates.isSuccess
    ? [a, compare ? b : undefined].filter((d): d is string => !!d && !days.includes(d))
    : [];
  const dayOptions = [...days, ...new Set(missing)].map((d) => ({
    id: d,
    label: dayLabel(d) + (missing.includes(d) ? " · нет снимка" : ""),
  }));
  function shareMap() {
    if (!map || !a || (compare && !b)) return;
    play(false);
    const link = atlasLink(
      { center: map.getCenter().toArray(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() },
      mode,
      a,
      compare && b ? { mode: second, day: b } : undefined,
      zone,
    );
    setShare(link);
  }
  const tilted = mode === "buildings" || (compare && second === "buildings");
  const err = [dates, one, compare ? two : undefined].find((q) => q?.isError);
  function title(day: string | undefined, loading: boolean, data: FeatureCollection) {
    if (day && missing.includes(day)) return dayLabel(day) + " · нет снимка";
    return day
      ? loading
        ? "Загрузка…"
        : dayLabel(day) + " · Объектов " + data.features.length
      : dates.isPending
        ? "Загрузка…"
        : "Нет снимков";
  }
  return (
    <>
      <PageHeader illustration="cartography" title="Картография" subtitle="Снимки реестра Москвы и свои слои" />
      {share && (
        <ShareView
          link={share}
          notice={
            layers.length || shapes.length
              ? "Загруженные файлы останутся только в этой вкладке. Участники увидят карту без ваших файлов."
              : undefined
          }
          close={() => setShare(undefined)}
        />
      )}
      <div ref={root} className={s.studio}>
        <Section
          title="Тематическая карта"
          actions={
            <>
              {!presenting && (
                <Button
                  size="sm"
                  isDisabled={
                    !map ||
                    !a ||
                    !one.isSuccess ||
                    (compare && !two.isSuccess) ||
                    !!missing.length ||
                    drawing ||
                    !!draft
                  }
                  onPress={shareMap}
                >
                  <FolderPlus size={16} aria-hidden /> В проект
                </Button>
              )}
              <Button size="sm" className={s.settings} aria-expanded={settings} onPress={() => setSettings(!settings)}>
                Параметры
              </Button>
              <Button
                size="sm"
                isDisabled={!!draft}
                onPress={() => {
                  if (document.fullscreenElement) {
                    void document.exitFullscreen().catch(() => toast.error("Не удалось выйти из презентации"));
                  } else if (root.current?.requestFullscreen) {
                    void root.current
                      .requestFullscreen()
                      .catch(() => toast.error("Браузер ограничил полноэкранный режим"));
                  } else toast.error("Полноэкранный режим недоступен");
                }}
              >
                <span className={s.enter}>Презентация</span>
                <span className={s.exit}>Выйти из презентации</span>
              </Button>
            </>
          }
        >
          {dates.isPending ? (
            <Skeleton height={640} />
          ) : (
            <>
              <div className={s.settingsPanel} data-open={settings}>
                <div className={s.controls}>
                  <Select
                    portal={presenting ? root.current : null}
                    label="Показатель"
                    value={mode}
                    options={options}
                    onChange={(v) => setMode(v as AtlasMode)}
                  />
                  {a && (
                    <Select
                      portal={presenting ? root.current : null}
                      label="Снимок"
                      value={a}
                      options={dayOptions}
                      onChange={(v) => {
                        play(false);
                        setLeft(v);
                      }}
                    />
                  )}
                  <Checkbox isSelected={compare} onChange={setCompare}>
                    Сравнить
                  </Checkbox>
                  {compare && (
                    <>
                      <Select
                        portal={presenting ? root.current : null}
                        label="Второй показатель"
                        value={second}
                        options={options}
                        onChange={(v) => setSecond(v as AtlasMode)}
                      />
                      {b && (
                        <Select
                          portal={presenting ? root.current : null}
                          label="Второй снимок"
                          options={dayOptions}
                          value={b}
                          onChange={setRight}
                        />
                      )}
                    </>
                  )}
                </div>
                {days.length > 1 && (
                  <div className={s.timeline}>
                    <div className={s.track}>
                      <Button
                        size="sm"
                        aria-label="Предыдущий снимок"
                        isDisabled={cursor <= 0}
                        onPress={() => step(cursor - 1)}
                      >
                        <ChevronLeft size={16} />
                      </Button>
                      <label>
                        <span className={s.hint}>
                          {cursor >= 0 && a
                            ? `${dayLabel(a)} · ${cursor + 1} из ${days.length}`
                            : "Выберите доступный снимок"}
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={days.length - 1}
                          aria-label="Шкала снимков"
                          aria-valuetext={a ? dayLabel(a) : ""}
                          value={Math.max(0, cursor)}
                          onChange={(e) => step(Number(e.target.value))}
                        />
                      </label>
                      <Button
                        size="sm"
                        aria-label="Следующий снимок"
                        isDisabled={cursor >= days.length - 1}
                        onPress={() => step(cursor + 1)}
                      >
                        <ChevronRight size={16} />
                      </Button>
                    </div>
                    <Button
                      size="sm"
                      onPress={() => {
                        if (!playing && (cursor < 0 || cursor === days.length - 1)) setLeft(days[0] ?? "");
                        play(!playing);
                      }}
                    >
                      {playing ? "Пауза" : "Динамика"}
                    </Button>
                    <Select
                      label="Скорость"
                      portal={presenting ? root.current : null}
                      value={speed}
                      onChange={setSpeed}
                      options={[
                        { id: "3200", label: "0,5×" },
                        { id: "1600", label: "1×" },
                        { id: "800", label: "2×" },
                      ]}
                    />
                  </div>
                )}
                <div className={s.controls}>
                  <Button
                    size="sm"
                    isDisabled={!!draft}
                    onPress={() => {
                      setCorner(undefined);
                      draw(!drawing);
                      setSettings(false);
                    }}
                  >
                    {drawing ? "Отмена" : "Выделить зону"}
                  </Button>
                  {drawing && (
                    <span role="status">
                      {corner ? "Укажите противоположный угол" : "Укажите первый угол на карте"}
                    </span>
                  )}
                  {zone && (
                    <>
                      <Button size="sm" onPress={() => setZone(undefined)}>
                        Вся Москва
                      </Button>
                      <a
                        className="btn btn-sm"
                        download="zone.geojson"
                        href={
                          "data:application/geo+json;charset=utf-8," +
                          encodeURIComponent(
                            JSON.stringify({
                              type: "FeatureCollection",
                              features: [{ type: "Feature", properties: {}, geometry: zoneGeometry(zone) }],
                            }),
                          )
                        }
                      >
                        Зона GeoJSON
                      </a>
                    </>
                  )}
                  {days.length === 1 && <span className="muted">Динамика доступна со второго дня наблюдений</span>}
                  {!presenting && (
                    <Checkbox isSelected={publication} onChange={setPublication}>
                      Публикационный PNG
                    </Checkbox>
                  )}
                  {publication && !presenting && (
                    <label className="field">
                      <span className="label">Подпись к карте</span>
                      <input
                        className="input"
                        placeholder="Например, схема размещения складов"
                        maxLength={120}
                        value={caption}
                        onChange={(e) => setCaption(e.target.value)}
                      />
                    </label>
                  )}
                </div>
                {!presenting && (
                  <div ref={editor}>
                    <SketchEditor
                      draft={draft}
                      setDraft={setDraft}
                      shapes={shapes}
                      setShapes={setShapes}
                      disabled={drawing}
                      mapReady={!!map}
                    />
                  </div>
                )}
              </div>
              {missing.length > 0 && (
                <p role="alert" className="notice notice-error">
                  Снимок по ссылке недоступен. Выберите другую дату.
                </p>
              )}
              {err && !missing.length && (
                <Button onPress={() => void err.refetch()}>Снимок недоступен. Повторить</Button>
              )}
              {presenting && drawing && (
                <Button size="sm" onPress={() => draw(false)}>
                  {corner ? "Укажите противоположный угол" : "Укажите первый угол"} · Отмена
                </Button>
              )}
              <div className={s.pair}>
                <AtlasMap
                  initial={camera}
                  tilted={tilted}
                  title={title(a, one.isPending, first)}
                  mode={mode}
                  features={first}
                  custom={custom}
                  focusLayer={imported}
                  loading={!!a && one.isPending}
                  sketch={sketch}
                  caption={publication ? caption : undefined}
                  pending={one.isPending || !!one.isError || !!draft || drawing || playing || !a || missing.includes(a)}
                  zone={zone}
                  onMap={setMap}
                  onPoint={onPoint}
                />
                {compare && (
                  <AtlasMap
                    initial={camera}
                    tilted={tilted}
                    title={title(b, two.isPending, last)}
                    mode={second}
                    features={last}
                    custom={custom}
                    focusLayer={imported}
                    loading={!!b && two.isPending}
                    sketch={sketch}
                    caption={publication ? caption : undefined}
                    pending={
                      two.isPending || !!two.isError || !!draft || drawing || playing || !b || missing.includes(b)
                    }
                    zone={zone}
                    peer={map}
                    onPoint={onPoint}
                  />
                )}
              </div>
            </>
          )}
        </Section>
      </div>
      <Section
        title="Пользовательские слои"
        description="GeoJSON, KML или CSV с полями lon, lat и name. Координаты WGS 84. Файлы остаются в этой вкладке до ухода со страницы."
      >
        <input
          className={s.file}
          aria-label="Добавить слой"
          type="file"
          accept=".geojson,.json,.kml,.csv"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            if (f) void add(f);
            e.currentTarget.value = "";
          }}
        />
        {layers.map((l) => (
          <div key={l.name} className={s.heading}>
            <Checkbox
              isSelected={l.visible}
              onChange={() => setLayers(layers.map((row) => (l === row ? { ...row, visible: !row.visible } : row)))}
            >
              {l.name} · {l.data.features.length}
            </Checkbox>
            {l.data.features.length === 1 && fromFeature(l.data.features[0]) && (
              <Button
                size="sm"
                isDisabled={!!draft || drawing || shapes.length >= 50 || !map}
                onPress={() => {
                  const shape = fromFeature(l.data.features[0]);
                  if (!shape) return;
                  setDraft({ ...shape, name: shape.name || l.name });
                  editor.current?.scrollIntoView({ block: "start" });
                }}
              >
                Изменить копию
              </Button>
            )}
            <Button size="sm" onPress={() => setLayers(layers.filter((x) => x !== l))}>
              Убрать
            </Button>
          </div>
        ))}
      </Section>
    </>
  );
}
