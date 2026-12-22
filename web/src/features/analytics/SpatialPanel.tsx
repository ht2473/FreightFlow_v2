import type { FeatureCollection, Geometry } from "geojson";
import { useMemo } from "react";
import { $api, problemMessage } from "@/shared/api/client";
import { num } from "@/shared/format";
import { usePageState } from "@/shared/pageTrail";
import { Button, Select, Skeleton } from "@/shared/ui";
import { NumberField } from "@/shared/ui/fields";
import { SegmentedControl } from "@/shared/ui/navigation";
import { useDebounced } from "@/shared/useDebounced";
import t from "../facilities/facilities.module.css";

import s from "./analytics.module.css";
import { MetricHelp } from "./MetricHelp";
import { MetricMap } from "./MetricMap";
import { useMetrics } from "./metrics";

/** Классы значимости Gi*: знак × уровень (горячие — красные, холодные — синие). */
const hotClasses = [
  { value: 99, color: "crit", label: "Горячая точка, 99 %" },
  { value: 95, color: "warn", label: "Горячая точка, 95 %" },
  { value: 90, color: "cat5", label: "Горячая точка, 90 %" },
  { value: -90, color: "cat6", label: "Холодная точка, 90 %" },
  { value: -95, color: "cat1", label: "Холодная точка, 95 %" },
  { value: -99, color: "info", label: "Холодная точка, 99 %" },
];

/** Горячие точки показателя ячеек (Getis–Ord Gi*) и кластеры объектов (DBSCAN). */
export function SpatialPanel() {
  const [mode, setMode] = usePageState("mode", "hotspots");
  return (
    <>
      <SegmentedControl
        label="Метод"
        options={[
          { id: "hotspots", label: "Горячие точки (Gi*)" },
          { id: "clusters", label: "Кластеры объектов (DBSCAN)" },
        ]}
        value={mode}
        onChange={setMode}
      />
      <details className={s.explain}>
        <summary className="disclosure learn">
          <span>Как выбрать метод и прочитать результат?</span>
          <span className="disclosure-state" aria-hidden="true" />
        </summary>
        <p>
          «Горячие точки» показывают, где рядом расположены ячейки с необычно высокими или низкими значениями
          показателя. Процент в легенде означает статистическую уверенность.
        </p>
        <p>
          «Кластеры» объединяют близкие объекты. Радиус задаёт расстояние до соседей, а минимум — сколько точек нужно
          рядом для образования плотной группы. Через цепочку соседей группа может быть шире радиуса.
        </p>
        <p>
          Увеличьте радиус, чтобы найти более разреженные группы. Выберите номер кластера, чтобы посмотреть его границы
          на карте. Площадь застройки — сумма площадей зданий в группе.
        </p>
      </details>
      <div style={{ marginTop: 16 }}>{mode === "hotspots" ? <Hotspots /> : <Clusters />}</div>
    </>
  );
}

function Hotspots() {
  const metrics = useMetrics();
  const options = (metrics.data ?? []).filter((m) => m.code.startsWith("h3."));
  const [metric, setMetric] = usePageState("metric", "h3.building_area");
  const [level, setLevel] = usePageState<"h3_8" | "h3_9">("level", "h3_8");
  const [k, setK] = usePageState("k", 1);
  const req = useMemo(() => ({ metric, level, k }), [metric, level, k]);
  const q = $api.useQuery("post", "/analytics/hotspots", { body: req }, { placeholderData: (prev) => prev });
  const geo = useMemo<FeatureCollection | undefined>(
    () =>
      q.data && {
        type: "FeatureCollection",
        features: q.data.significant.map((h) => ({
          type: "Feature",
          id: h.h3,
          properties: { entity: h.h3, label: `z = ${num(h.z, 2)}`, value: h.sign * h.confidence },
          geometry: h.geometry as unknown as Geometry,
        })),
      },
    [q.data],
  );
  return (
    <>
      <div className={s.toolbar}>
        <div className={s.metricField}>
          <Select
            label="Показатель ячеек"
            options={options.map((m) => ({ id: m.code, label: m.title }))}
            value={metric}
            onChange={setMetric}
          />
          <MetricHelp def={metrics.byCode.get(metric)} />
        </div>
        <Select
          label="Ячейки"
          options={[
            { id: "h3_8", label: "≈ 0,7 км² (разрешение 8)" },
            { id: "h3_9", label: "≈ 0,1 км² (разрешение 9)" },
          ]}
          value={level}
          onChange={(v) => setLevel(v as "h3_8" | "h3_9")}
        />
        <NumberField label="Соседство, колец" value={k} minValue={1} maxValue={3} onChange={(v) => setK(v ?? 1)} />
      </div>
      {q.error ? (
        <div className="notice notice-error" role="alert">
          {problemMessage(q.error)}
        </div>
      ) : !q.data || !geo ? (
        <Skeleton height={520} />
      ) : (
        <>
          <details className="explanation">
            <summary className="disclosure">
              Значимые ячейки · горячих {num(q.data.hot)} · холодных {num(q.data.cold)} из {num(q.data.cells)}
            </summary>
            Getis–Ord Gi* · {q.data.k} колец с центральной ячейкой · бинарные веса · среднее {num(q.data.mean, 2)} · σ ={" "}
            {num(q.data.sd, 2)}
          </details>
          <MetricMap
            geo={geo}
            label="Горячие и холодные точки"
            format={(v) => `${v > 0 ? "горячая" : "холодная"} ${Math.abs(v)} %`}
            classes={hotClasses}
          />
        </>
      )}
    </>
  );
}

function Clusters() {
  const [query, setQuery] = usePageState("query", "");
  const [sort, setSort] = usePageState("sort", "id");
  const [focus, setFocus] = usePageState<number | null>("focus", null);
  const [eps, setEps] = usePageState("eps", 500);
  const [min, setMin] = usePageState("min", 5);
  const req = useDebounced(
    useMemo(() => ({ epsM: eps, minPoints: min }), [eps, min]),
    300,
  );
  const q = $api.useQuery("post", "/analytics/clusters", { body: req }, { placeholderData: (prev) => prev });
  const geo = useMemo<FeatureCollection | undefined>(
    () =>
      q.data && {
        type: "FeatureCollection",
        features: q.data.clusters.map((c) => ({
          type: "Feature",
          id: c.id,
          properties: {
            entity: String(c.id),
            label: `Кластер ${c.id}: ${num(c.facilities)} объектов`,
            value: c.facilities,
          },
          geometry: c.hull as unknown as Geometry,
        })),
      },
    [q.data],
  );
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase().replaceAll("ё", "е");
    return (q.data?.clusters ?? [])
      .filter(
        (c) =>
          !needle ||
          String(c.id) === needle.replace(/^№\s*/, "") ||
          c.names.some((n) => n.toLowerCase().replaceAll("ё", "е").includes(needle)),
      )
      .sort(
        (a, b) =>
          (sort === "count"
            ? b.facilities - a.facilities
            : sort === "area"
              ? b.buildingAreaM2 - a.buildingAreaM2
              : 0) || a.id - b.id,
      );
  }, [q.data, query, sort]);
  const active = rows.find((c) => c.id === focus);
  const highlight = useMemo(() => new Set(active ? [String(active.id)] : []), [active]);
  const go = (id: string) => {
    requestAnimationFrame(() => {
      const node = document.getElementById(id);
      node?.focus({ preventScroll: true });
      node?.scrollIntoView({ block: "nearest" });
    });
  };
  return (
    <>
      <div className={s.toolbar}>
        <NumberField
          label="Радиус соседства"
          unit="м"
          value={eps}
          minValue={50}
          maxValue={10000}
          step={50}
          onChange={(v) => {
            setFocus(null);
            setEps(v ?? 500);
          }}
        />
        <NumberField
          label="Наименьшее число объектов"
          value={min}
          minValue={2}
          maxValue={100}
          onChange={(v) => {
            setFocus(null);
            setMin(v ?? 5);
          }}
        />
      </div>
      {q.error ? (
        <div className="notice notice-error" role="alert">
          {problemMessage(q.error)}
        </div>
      ) : !q.data || !geo ? (
        <Skeleton height={520} />
      ) : (
        <div className={s.layout}>
          <div>
            <p className={s.note}>
              Кластеров {num(q.data.clusters.length)} · вне групп {num(q.data.noise)} из {num(q.data.total)} · DBSCAN,{" "}
              {num(q.data.epsM)} м, от {q.data.minPoints} объектов.
            </p>
            <div className={s.clusterTools}>
              <label className="label">
                Поиск по таблице
                <input
                  type="search"
                  className="input"
                  placeholder="Номер или название из списка"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setFocus(null);
                  }}
                />
              </label>
              <Select
                label="Сортировка"
                value={sort}
                onChange={setSort}
                options={[
                  { id: "id", label: "По номеру" },
                  { id: "count", label: "Больше объектов" },
                  { id: "area", label: "Больше площадь" },
                ]}
              />
            </div>
            <p className={s.note} role="status">
              {q.isPlaceholderData
                ? "Обновляем расчёт…"
                : !q.data.clusters.length
                  ? "Кластеров нет. Попробуйте увеличить радиус или уменьшить число объектов."
                  : rows.length
                    ? "В таблице " +
                      rows.length +
                      " из " +
                      q.data.clusters.length +
                      ". Нажмите номер, чтобы увидеть кластер на карте."
                    : "Совпадений нет."}{" "}
              {query && (
                <Button size="sm" onPress={() => setQuery("")}>
                  Сбросить поиск
                </Button>
              )}
            </p>
            {rows.length > 0 && (
              <div className={s.clusters}>
                <table className={t.table} aria-label="Кластеры объектов">
                  <thead>
                    <tr>
                      <th scope="col">Кластер</th>
                      <th scope="col" className={t.right}>
                        Объектов
                      </th>
                      <th scope="col" className={t.right}>
                        Застройка, м²
                      </th>
                      <th scope="col">Крупнейшие объекты</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr key={c.id} data-current={active?.id === c.id}>
                        <td>
                          <button
                            type="button"
                            className={s.clusterId}
                            disabled={q.isPlaceholderData}
                            id={"cluster-" + c.id}
                            aria-label={"Кластер " + c.id + " на карте"}
                            onClick={() => {
                              setFocus(c.id);
                              go("cluster-map");
                            }}
                          >
                            № {c.id}
                          </button>
                        </td>
                        <td className={`${t.right} num`} data-label="Объектов">
                          {num(c.facilities)}
                        </td>
                        <td className={`${t.right} num`} data-label="Застройка, м²">
                          {num(c.buildingAreaM2)}
                        </td>
                        <td data-label="Крупнейшие объекты">
                          <div className={s.names}>
                            {c.names.length
                              ? [...new Set(c.names)].map((name) => {
                                  const n = c.names.filter((x) => x === name).length;
                                  return (
                                    <span key={name}>
                                      {name || "Без названия"}
                                      {n > 1 ? " × " + n : ""}
                                    </span>
                                  );
                                })
                              : "—"}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div id="cluster-map" tabIndex={-1} className={s.clusterMap}>
            {active && (
              <div className={s.clusterActions}>
                <b>Кластер № {active.id}</b>
                <Button size="sm" onPress={() => go("cluster-" + active.id)}>
                  К строке
                </Button>
                <Button size="sm" onPress={() => setFocus(null)}>
                  Весь город
                </Button>
              </div>
            )}
            <MetricMap
              geo={geo}
              label="Кластеры объектов"
              highlight={highlight}
              focus={active?.center ?? null}
              format={(v) => num(v)}
            />
            {q.data.clusters.length > 0 && (
              <p className={s.note}>Цвет показывает число объектов в кластере. Поиск меняет только таблицу.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
