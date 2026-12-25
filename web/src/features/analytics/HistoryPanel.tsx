import { Link } from "@tanstack/react-router";
import type { FeatureCollection } from "geojson";
import { useMemo, useState } from "react";
import { $api, problemMessage } from "@/shared/api/client";
import { num } from "@/shared/format";
import { EmptyState, Select, Skeleton } from "@/shared/ui";
import t from "../facilities/facilities.module.css";
import s from "./analytics.module.css";
import { type HistoryMode, historyMap, populationHistory } from "./history";
import { MetricMap, useTerritoryOpen } from "./MetricMap";
import { useRows } from "./useRows";

const modes = [
  { id: "change", label: "Изменение, чел." },
  { id: "percent", label: "Изменение, %" },
  { id: "total", label: "Численность, чел." },
];
const yearOption = (y: number) => ({ id: String(y), label: String(y) });
export function HistoryPanel() {
  const [level, setLevel] = useState<"district" | "okrug">("district");
  const [start, setStart] = useState<number>();
  const [end, setEnd] = useState<number>();
  const [mode, setMode] = useState<HistoryMode>("change");
  const list = $api.useQuery("get", "/territories", { params: { query: { kind: level } } }, { staleTime: 60_000 });
  const geo = $api.useQuery("get", "/metrics/{code}/geo", {
    params: { path: { code: "territory.facilities" }, query: { level } },
  });
  const open = useTerritoryOpen(level);
  const years = useMemo(
    () => [...new Set(list.data?.flatMap((r) => r.residentsByYear?.map((v) => v.year) ?? []))].sort((a, b) => a - b),
    [list.data],
  );
  const actual: HistoryMode = years.length === 1 ? "total" : mode;
  const from = start && years.slice(0, -1).includes(start) ? start : (years[0] ?? 0);
  const ends = actual === "total" ? years : years.filter((y) => y > from);
  const to = end && ends.includes(end) ? end : (ends.at(-1) ?? 0);
  const data = useMemo(() => populationHistory(list.data ?? [], from, to, actual), [list.data, from, to, actual]);
  const features = useMemo(
    () => historyMap(geo.data as unknown as FeatureCollection | undefined, data),
    [geo.data, data],
  );
  const { shown, more, mapId, jump } = useRows(data);
  const fmt = (v: number) =>
    `${actual !== "total" && v > 0 ? "+" : ""}${num(v, actual === "percent" ? 2 : 0)} ${actual === "percent" ? "%" : "чел."}`;
  const title = `Население · ${actual === "total" ? to : `${from}–${to}`}`;
  return (
    <>
      <div className={s.toolbar}>
        <Select
          label="Территории"
          options={[
            { id: "district", label: "Районы" },
            { id: "okrug", label: "Округа" },
          ]}
          value={level}
          onChange={(v) => setLevel(v === "okrug" ? "okrug" : "district")}
        />
        {years.length > 1 && (
          <Select label="Показатель" options={modes} value={actual} onChange={(v) => setMode(v as HistoryMode)} />
        )}
        {years.length > 1 && actual !== "total" && (
          <Select
            label="Начальный год"
            options={years.slice(0, -1).map(yearOption)}
            value={String(from)}
            onChange={(v) => setStart(Number(v))}
          />
        )}
        {years.length > 0 && (
          <Select
            label={actual === "total" ? "Год" : "Конечный год"}
            options={ends.map(yearOption)}
            value={String(to)}
            onChange={(v) => setEnd(Number(v))}
          />
        )}
      </div>
      <p className={s.note}>
        Росстат, население на 1 января. Использованы текущие границы. Изменения границ могут повлиять на сопоставимость.
        Округа показаны за годы, когда есть сведения обо всех районах.
      </p>
      {list.error ? (
        <div role="alert" className="notice notice-error">
          {problemMessage(list.error)}
        </div>
      ) : list.isPending ? (
        <Skeleton height={280} />
      ) : !data.length ? (
        <EmptyState title="Нет данных за выбранный период">Проверьте годы и уровень территории.</EmptyState>
      ) : (
        <>
          <p role="status" className={s.note}>
            {title}. В таблице {data.length} из {list.data?.length}.{" "}
            {actual !== "total" && "Для сравнения нужны оба значения."}{" "}
            {actual === "percent" && "Изменение в процентах рассчитано к начальному году с ненулевой численностью."}{" "}
            Шкала карты пересчитывается при выборе периода.
          </p>
          <div className={s.layout}>
            <div className={s.tableScroll}>
              {features.features.length > 0 && jump}
              <table className={`${t.table} ${s.ranking}`} aria-label={title}>
                <thead>
                  <tr>
                    <th className={t.right}>Место</th>
                    <th>{level === "district" ? "Район" : "Округ"}</th>
                    <th className={t.right}>{modes.find((m) => m.id === actual)?.label}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, i) => (
                    <tr key={r.id}>
                      <td className={t.right}>{i + 1}</td>
                      <td>
                        <Link to="/territories/$territoryId" params={{ territoryId: r.id }} className={s.territoryLink}>
                          {r.name}
                        </Link>
                      </td>
                      <td className={`${t.right} num`}>{fmt(r.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {more}
            </div>
            {geo.error ? (
              <div role="alert" className="notice notice-error">
                {problemMessage(geo.error)}
              </div>
            ) : geo.isPending ? (
              <Skeleton height={380} />
            ) : features.features.length ? (
              <div>
                {features.features.length < data.length && (
                  <p className={s.note}>
                    Границы доступны для {features.features.length} из {data.length} территорий.
                  </p>
                )}
                <MetricMap id={mapId} geo={features} label={title} format={fmt} onSelect={open} />
              </div>
            ) : (
              <EmptyState title="Границы не загружены">Данные доступны в таблице.</EmptyState>
            )}
          </div>
        </>
      )}
    </>
  );
}
