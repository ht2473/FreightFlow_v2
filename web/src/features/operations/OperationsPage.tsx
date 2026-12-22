import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowDown, FileText, Map as MapIcon } from "lucide-react";
import { useMemo } from "react";
import { Guard } from "@/app/Guard";
import { $api, problemMessage } from "@/shared/api/client";
import { num } from "@/shared/format";
import { dayLabel, dayNumber } from "@/shared/map/dataLayers";
import {
  Badge,
  Button,
  cellClass,
  EmptyState,
  PageHeader,
  Section,
  Select,
  Skeleton,
  TextField,
  tableClass,
} from "@/shared/ui";
import { Chart } from "@/shared/ui/Chart";
import { KpiTile } from "@/shared/ui/KpiTile";

import { workKindLabel } from "../facilities/labels";
import { formatCenter } from "../map/state";
import s from "./operations.module.css";

const date = (iso: string) => dayLabel(dayNumber(new Date(iso)));

/** Сводка работ — тот же ответ, что у отчёта «Дорожные работы» (/report-data/roadworks). */
interface Roadworks {
  days: number;
  active: number;
  planned: number;
  closures: number;
  byKind: Record<string, number>;
  works: Work[];
  series: { day: string; value: number }[];
}

interface Work {
  sourceId?: string;
  lastSeen?: string;
  id: string;
  title: string;
  kind: "repair" | "emergency" | "closure";
  place: string;
  district: string;
  state: "active" | "planned";
  closure: boolean;
  start?: string;
  end?: string;
  facilities: number;
  impactKm: number;
  geometry?: { type: string; coordinates?: unknown; geometries?: Work["geometry"][] };
}

type StateFilter = "all" | "active" | "planned" | "closure" | "emergency";

const stateFilters: { id: StateFilter; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "active", label: "Идут" },
  { id: "planned", label: "Начнутся" },
  { id: "closure", label: "С перекрытием" },
  { id: "emergency", label: "Аварийные" },
];

export function OperationsPage() {
  return (
    <Guard permission="map.view">
      <Operations />
    </Guard>
  );
}

function Operations() {
  const search = useSearch({ from: "/operations" });
  const nav = useNavigate({ from: "/operations" });
  const { days = 14, state: filter = "all", q: text = "", sort = "priority" } = search;
  const change = (patch: Partial<typeof search>) =>
    void nav({ replace: true, search: (prev: typeof search) => ({ ...prev, page: undefined, ...patch }) });
  const size = 25;
  const q = $api.useQuery("get", "/report-data/roadworks", { params: { query: { days } } });
  const d = q.data as Roadworks | undefined;

  const shown = useMemo(() => {
    const needle = text.trim().toLowerCase();
    const rows = (d?.works ?? []).filter(
      (w) =>
        (filter === "all" ||
          (filter === "closure" ? w.closure : filter === "emergency" ? w.kind === "emergency" : w.state === filter)) &&
        (!needle ||
          `${w.sourceId ?? ""} ${w.title} ${w.place} ${w.district} ${workKindLabel[w.kind]}`
            .toLowerCase()
            .includes(needle)),
    );
    if (sort === "near") rows.sort((a, b) => b.facilities - a.facilities);
    if (sort === "impact") rows.sort((a, b) => b.impactKm - a.impactKm);
    if (sort === "date") rows.sort((a, b) => (a.start ?? "~").localeCompare(b.start ?? "~"));
    return rows;
  }, [d, filter, text, sort]);
  const page = Math.min(search.page ?? 1, Math.max(1, Math.ceil(shown.length / size)));
  const start = (page - 1) * size;
  const jump = () =>
    requestAnimationFrame(() => document.getElementById("work-list")?.scrollIntoView({ block: "start" }));
  const reset = () => change({ state: undefined, q: undefined, sort: undefined });

  return (
    <>
      <PageHeader
        illustration="works"
        title="Оперативная обстановка"
        subtitle={`Текущие работы и планы на ${days}\u00a0дней. Влияние на сеть и объекты`}
        actions={
          <div className={s.planTools}>
            <Select
              label="Период планов"
              value={String(days)}
              options={[7, 14, 30, 90].map((n) => ({ id: String(n), label: n + " дней" }))}
              onChange={(v) => change({ days: Number(v) as typeof days })}
            />
            <Button isDisabled={q.isFetching} onPress={() => void q.refetch()}>
              {q.isFetching ? "Обновление…" : "Обновить"}
            </Button>
            <Link to="/map" search={{ l: "facilities,facility_areas,rings,road_works" }} className="btn">
              <MapIcon size={14} aria-hidden /> На карте
            </Link>
            <Link to="/reports" search={{ template: "roadworks" }} className="btn">
              <FileText size={14} aria-hidden /> Отчёт
            </Link>
          </div>
        }
      />
      {q.isPending ? (
        <Skeleton height={320} />
      ) : q.error || !d ? (
        <div className="notice notice-error" role="alert">
          {problemMessage(q.error)} <Button onPress={() => void q.refetch()}>Повторить</Button>
        </div>
      ) : (
        <div className={s.page}>
          {d.works.length >= 500 && (
            <p className="notice">
              Сводка и поиск охватывают первые 500 работ по приоритету. Выберите более короткий период, чтобы сузить
              список.
            </p>
          )}
          <div className={s.kpis}>
            {(
              [
                { state: "active", label: "Идут сейчас", value: d.active },
                { state: "planned", label: "Начнутся за " + days + " дней", value: d.planned },
                { state: "closure", label: "С перекрытием проезжей части", value: d.closures },
                { state: "emergency", label: "Аварийных", value: d.byKind.emergency ?? 0 },
              ] as const
            ).map((item) => (
              <div key={item.state} className={s.tile}>
                <KpiTile label={item.label} value={item.value} source="Портал открытых данных Москвы" />
                <Button
                  size="sm"
                  onPress={() => {
                    change({ state: item.state, q: undefined });
                    jump();
                  }}
                  aria-label={"К списку работ · " + item.label}
                >
                  К списку работ <ArrowDown size={14} aria-hidden />
                </Button>
              </div>
            ))}
          </div>
          {d.series.length > 1 && (
            <Section title="Активные работы по дням" description="Москва, ежедневные снимки состояния">
              <Chart
                label="Идущие дорожные работы по дням"
                labels={d.series.map((p) => date(p.day))}
                series={[{ name: "Идущие работы", kind: "line", color: "acc", data: d.series.map((p) => p.value) }]}
                height={220}
                exportName="works-active"
                compact
              />
            </Section>
          )}
          <Section
            title="Работы"
            description="Статус на дату загрузки. Один адрес может иметь несколько номеров работ. Длина сети учитывает участки в зоне работ. Фильтры действуют на список."
            flush
          >
            <div id="work-list" className={s.filters}>
              <Select
                label="Показать работы"
                value={filter}
                onChange={(v) => change({ state: v as StateFilter })}
                options={stateFilters}
              />
              <TextField
                searchIcon
                label="Поиск"
                placeholder="Адрес, район, вид или номер"
                value={text}
                onChange={(v) => change({ q: v || undefined })}
                maxLength={200}
              />
              <Select
                label="Сортировка"
                value={sort}
                onChange={(v) => change({ sort: v as typeof sort })}
                options={[
                  { id: "priority", label: "По приоритету" },
                  { id: "near", label: "Больше объектов рядом" },
                  { id: "impact", label: "Длиннее участок" },
                  { id: "date", label: "По дате начала" },
                ]}
              />
              {(filter !== "all" || text || sort !== "priority") && (
                <Button size="sm" onPress={reset}>
                  Сбросить фильтры
                </Button>
              )}
              <span className={s.count}>
                {shown.length > 0
                  ? `${start + 1}–${Math.min(start + size, shown.length)} из ${num(shown.length)}`
                  : "Нет совпадений"}
              </span>
            </div>
            {shown.length === 0 ? (
              <EmptyState illustration="detour" title="Работ не найдено">
                Измените фильтр или запрос.
              </EmptyState>
            ) : (
              <div className={s.scroll}>
                <table className={tableClass} aria-label="Дорожные работы">
                  <thead>
                    <tr>
                      <th>Работа</th>
                      <th>Вид</th>
                      <th>Район</th>
                      <th>Сроки</th>
                      <th className={cellClass.right}>Объектов в 500 м</th>
                      <th className={cellClass.right}>Затронуто сети, км</th>
                      <th>
                        <span className="visually-hidden">Действия</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.slice(start, start + size).map((w) => (
                      <WorkRow key={w.id} w={w} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {shown.length > size && (
              <div className={s.pagination}>
                <Button
                  size="sm"
                  isDisabled={page === 1}
                  onPress={() => {
                    change({ page: page - 1 });
                    jump();
                  }}
                >
                  Назад
                </Button>
                <span role="status">
                  {page} из {Math.ceil(shown.length / size)}
                </span>
                <Button
                  size="sm"
                  isDisabled={start + size >= shown.length}
                  onPress={() => {
                    change({ page: page + 1 });
                    jump();
                  }}
                >
                  Далее
                </Button>
              </div>
            )}
          </Section>
        </div>
      )}
    </>
  );
}

function WorkRow({ w }: { w: Work }) {
  const center = firstPoint(w.geometry);
  return (
    <tr>
      <td>
        <div className={s.title}>{w.title}</div>
        {w.place && <div className={s.muted}>{w.place}</div>}
        {w.sourceId && (
          <div className={s.muted}>
            Запись № {w.sourceId}
            {w.lastSeen && ` · данные от ${date(w.lastSeen)}`}
          </div>
        )}
      </td>
      <td>
        <div className={s.badges}>
          <Badge tone={w.kind === "emergency" ? "crit" : w.kind === "closure" ? "warn" : "neutral"}>
            {workKindLabel[w.kind]}
          </Badge>
          {w.closure && <Badge tone="crit">перекрытие</Badge>}
        </div>
      </td>
      <td data-label="Район">{w.district || "—"}</td>
      <td data-label="Сроки" className={s.nowrap}>
        <div>{w.state === "active" ? "идёт" : "начнётся"}</div>
        <div className={s.muted}>
          {w.start && w.end
            ? `${date(w.start)} – ${date(w.end)}`
            : w.start
              ? `с ${date(w.start)}, окончание не указано`
              : w.end
                ? `по ${date(w.end)}`
                : "сроки не указаны"}
        </div>
      </td>
      <td data-label="Объектов в 500 м" className={`${cellClass.right} num`}>
        {num(w.facilities)}
      </td>
      <td data-label="Затронуто сети, км" className={`${cellClass.right} num`}>
        {num(w.impactKm, 2)}
      </td>
      {center && (
        <td className={cellClass.right}>
          <Link
            to="/map"
            search={{
              c: formatCenter(center[0], center[1]),
              z: 15,
              day: w.state === "planned" && w.start ? dayNumber(new Date(w.start)) : undefined,
              l: "facilities,facility_areas,rings,road_works,restrictions",
              pin: formatCenter(center[0], center[1]),
              pt: w.place || w.title,
            }}
            className={s.mapLink}
          >
            На карте
          </Link>
        </td>
      )}
    </tr>
  );
}

/** Первая точка геометрии работы — центр для перехода на карту. */
function firstPoint(g: Work["geometry"]): [number, number] | null {
  if (g?.geometries) {
    for (const part of g.geometries) {
      const p = firstPoint(part);
      if (p) {
        return p;
      }
    }
    return null;
  }
  let c: unknown = g?.coordinates;
  while (Array.isArray(c) && Array.isArray(c[0])) {
    c = c[0];
  }
  return Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number" ? [c[0], c[1]] : null;
}
