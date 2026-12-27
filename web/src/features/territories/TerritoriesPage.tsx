import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Columns3,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Guard } from "@/app/Guard";
import { $api, problemMessage, type Schemas } from "@/shared/api/client";
import { num } from "@/shared/format";
import { Button, EmptyState, PageHeader, Section, Select, Skeleton, TextField } from "@/shared/ui";
import { SegmentedControl } from "@/shared/ui/navigation";
import t from "../facilities/facilities.module.css";

import { Comparison } from "./Comparison";
import { districtName, formatSort, parseSort, sortRows, type TerritorySearch } from "./search";
import { supply } from "./supply";
import s from "./territories.module.css";

type Row = Schemas["TerritoryRow"];

interface Column {
  id: string;
  title: string;
  numeric?: boolean;
  cell: (r: Row) => React.ReactNode;
}

const dash = (v: number | undefined, digits = 0) => (v === undefined ? "—" : num(v, digits));

/** Колонки таблицы территорий; у районов есть колонка округа. */
export function territoryColumns(withParent: boolean, district = withParent): Column[] {
  return [
    {
      id: "name",
      title: district ? "Район" : "Округ",
      cell: (r) => (
        <Link to="/territories/$territoryId" params={{ territoryId: r.id }} className={s.open}>
          <span className={t.name} title={r.name}>
            {district ? districtName(r.name) : r.name}
          </span>
          <ChevronRight size={14} aria-hidden />
        </Link>
      ),
    },
    ...(withParent ? [{ id: "parent", title: "Округ", cell: (r: Row) => r.parentName ?? "—" }] : []),
    { id: "area", title: "Площадь, км²", numeric: true, cell: (r) => num(r.areaKm2, r.areaKm2 < 10 ? 1 : 0) },
    { id: "population", title: "Население", numeric: true, cell: (r) => dash(r.population) },
    { id: "density", title: "Население, чел./км²", numeric: true, cell: (r) => dash(r.density) },
    { id: "facilities", title: "Объекты", numeric: true, cell: (r) => num(r.facilities) },
    {
      id: "facilitiesPerThousand",
      title: "Объекты на 1 000 чел.",
      numeric: true,
      cell: (r) => dash(supply(r, null).facilities, 2),
    },
    { id: "warehouses", title: "Склады", numeric: true, cell: (r) => dash(r.warehouses) },
    {
      id: "storagePerThousand",
      title: "Склады, м² на 1 000 чел.",
      numeric: true,
      cell: (r) => dash(supply(r, null).perThousand, 1),
    },
    { id: "building", title: "Застройка, м²", numeric: true, cell: (r) => num(r.buildingAreaM2) },
    {
      id: "buildingDensity",
      title: "Застройка, м²/км²",
      numeric: true,
      cell: (r) => (r.areaKm2 > 0 ? num(r.buildingAreaM2 / r.areaKm2) : "—"),
    },
    { id: "poi", title: "Точки инфраструктуры", numeric: true, cell: (r) => num(r.poi) },
    { id: "works", title: "Активные работы", numeric: true, cell: (r) => num(r.worksActive) },
  ];
}

/** Таблица территорий с сортировкой по любой колонке. */
const supplementary = new Set([
  "density",
  "buildingDensity",
  "poi",
  "warehouses",
  "facilitiesPerThousand",
  "storagePerThousand",
]);
export function TerritoryTable({
  full = true,
  rows,
  label,
  withParent,
  sort,
  onSort,
}: {
  full?: boolean;
  rows: Row[];
  label: string;
  withParent: boolean;
  sort: { id: string; desc: boolean };
  onSort: (next: { id: string; desc: boolean }) => void;
}) {
  const columns = territoryColumns(withParent, rows[0]?.kind === "district").filter(
    (c) => full || !supplementary.has(c.id),
  );
  return (
    <div className={s.results}>
      <div className={s.compactSort}>
        <Select
          label="Сортировка"
          value={sort.id}
          options={columns.map((c) => ({ id: c.id, label: c.title }))}
          onChange={(id) => onSort({ id, desc: Boolean(columns.find((c) => c.id === id)?.numeric) })}
        />
        <Button
          aria-label={sort.desc ? "Сортировать по возрастанию" : "Сортировать по убыванию"}
          onPress={() => onSort({ ...sort, desc: !sort.desc })}
        >
          {sort.desc ? <ArrowDown size={16} aria-hidden /> : <ArrowUp size={16} aria-hidden />}
        </Button>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: прокрутка таблицы с клавиатуры */}
      <section className={s.scroll} aria-label={`Прокрутка таблицы «${label}»`} tabIndex={0}>
        <table className={t.table} aria-label={label}>
          <thead>
            <tr>
              {columns.map((c) => {
                const sorted = sort.id === c.id ? (sort.desc ? "desc" : "asc") : undefined;
                return (
                  <th
                    scope="col"
                    key={c.id}
                    className={c.numeric ? t.right : undefined}
                    aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                  >
                    <button
                      type="button"
                      className={t.sortButton}
                      // Первое нажатие: числа — по убыванию, названия — по алфавиту.
                      onClick={() => onSort({ id: c.id, desc: sorted ? sorted === "asc" : Boolean(c.numeric) })}
                    >
                      {c.title}
                      {!sorted && <ArrowUpDown size={12} aria-hidden />}
                      {sorted === "asc" && <ArrowUp size={13} aria-hidden />}
                      {sorted === "desc" && <ArrowDown size={13} aria-hidden />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                {columns.map((c) => (
                  <td data-label={c.title} key={c.id} className={c.numeric ? `${t.right} num` : undefined}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function TerritoriesPage() {
  return (
    <Guard permission="map.view">
      <Territories />
    </Guard>
  );
}

function Territories() {
  const search = useSearch({ from: "/territories" });
  const navigate = useNavigate({ from: "/territories" });
  const set = (patch: Partial<TerritorySearch>) =>
    navigate({ search: (prev: TerritorySearch) => ({ ...prev, ...patch }), replace: true });
  const kind = search.kind ?? "district";
  const list = $api.useQuery("get", "/territories", { params: { query: { kind } } }, { staleTime: 60_000 });
  const [expanded, setExpanded] = useState(false);
  const district = kind === "district";
  const parsed = parseSort(search.sort);
  const sort = !district && parsed.id === "parent" ? parseSort(undefined) : parsed;
  const groups = useMemo(
    () =>
      Array.from(new Set(list.data?.flatMap((r) => (r.parentName ? [r.parentName] : [])))).sort((a, b) =>
        a.localeCompare(b, "ru"),
      ),
    [list.data],
  );
  const group =
    district && search.districtGroup && groups.includes(search.districtGroup) ? search.districtGroup : undefined;
  const full = search.view === "full" || supplementary.has(sort.id);
  const rows = sortRows(
    group ? (list.data ?? []).filter((r) => r.parentName === group) : (list.data ?? []),
    search.q,
    sort,
  );
  const reset = () => set({ q: undefined, districtGroup: undefined, sort: undefined });
  const filtered = Boolean(search.q || group || search.sort);
  const years = [...new Set(list.data?.flatMap((r) => (r.populationYear ? [r.populationYear] : [])))];
  const year = years.length === 1 ? years[0] : undefined;
  const compared = [...new Set(search.compare?.split(","))]
    .slice(0, 4)
    .flatMap((id) => list.data?.filter((r) => r.id === id) ?? []);
  const compare = (ids: string[]) => set({ compare: ids.join(",") || undefined });

  return (
    <>
      <PageHeader
        illustration={kind === "okrug" ? "boundary" : "districts"}
        title="Территории"
        actions={
          compared.length < 2 && (list.isPending || (list.data && list.data.length >= 2)) ? (
            <Button
              isDisabled={list.isPending}
              onPress={() => compare([...new Set([...rows, ...(list.data ?? [])])].slice(0, 2).map((r) => r.id))}
            >
              <Columns3 size={15} aria-hidden />
              Сравнить территории
            </Button>
          ) : undefined
        }
        subtitle="Выберите территорию для просмотра карты и показателей."
      />
      {compared.length >= 2 && list.data && (
        <Comparison all={list.data} selected={compared} change={compare} received={list.dataUpdatedAt} />
      )}
      <Section>
        <div className={s.controls}>
          <div className={s.toolbar} data-level={kind} data-expanded={expanded}>
            <div className={s.choice}>
              <span className="label">Уровень</span>
              <SegmentedControl
                label="Уровень территорий"
                options={[
                  { id: "district", label: "Районы" },
                  { id: "okrug", label: "Округа" },
                ]}
                value={kind}
                onChange={(k) =>
                  set({
                    kind: k === "district" ? undefined : "okrug",
                    compare: undefined,
                    q: undefined,
                    districtGroup: undefined,
                    sort: sort.id === "parent" ? undefined : search.sort,
                  })
                }
              />
            </div>
            <TextField
              searchIcon
              label={kind === "district" ? "Поиск по районам" : "Поиск по округам"}
              value={search.q ?? ""}
              onChange={(q) => set({ q: q || undefined })}
              placeholder={kind === "district" ? "Район или округ" : "Название или сокращение"}
            />
            <Button className={s.options} aria-expanded={expanded} onPress={() => setExpanded(!expanded)}>
              <SlidersHorizontal size={15} aria-hidden />
              {district ? (group ?? "Все округа") : "Столбцы"} · {full ? "Все показатели" : "Основные"}
              <ChevronDown size={16} aria-hidden />
            </Button>
            {district && (
              <Select
                label="Округ"
                value={group ?? "all"}
                onChange={(v) => set({ districtGroup: v === "all" ? undefined : v })}
                options={[{ id: "all", label: "Все округа" }, ...groups.map((id) => ({ id, label: id }))]}
              />
            )}
            <div className={s.choice}>
              <span className="label">Столбцы</span>
              <SegmentedControl
                label="Показатели таблицы"
                options={[
                  { id: "core", label: "Основные" },
                  { id: "full", label: "Все показатели" },
                ]}
                value={full ? "full" : "core"}
                onChange={(v) =>
                  set({
                    view: v === "full" ? "full" : undefined,
                    sort: v === "core" && supplementary.has(sort.id) ? undefined : search.sort,
                  })
                }
              />
            </div>
          </div>
          {!list.isPending && !list.error && (
            <div className={s.summary}>
              <span role="status">
                {district ? "Районов" : "Округов"}{" "}
                <strong className="num">
                  {num(rows.length)} из {num(list.data?.length ?? 0)}
                </strong>
              </span>
              <span className={s.hint}>Нажмите заголовок столбца для сортировки</span>
              {filtered && (
                <Button size="sm" onPress={reset}>
                  <RotateCcw size={13} aria-hidden />
                  Сбросить
                </Button>
              )}
            </div>
          )}
        </div>
        {list.error ? (
          <div className="notice notice-error" role="alert">
            {problemMessage(list.error)}
          </div>
        ) : list.isPending ? (
          <Skeleton height={240} />
        ) : rows.length === 0 ? (
          <EmptyState illustration="atlas" title="Территорий не найдено">
            {group ? "Смените округ или сбросьте фильтры." : "Попробуйте другое название."}
          </EmptyState>
        ) : (
          <>
            <TerritoryTable
              rows={rows}
              full={full}
              label={kind === "okrug" ? "Округа" : "Районы"}
              withParent={kind === "district"}
              sort={sort}
              onSort={(next) => set({ sort: formatSort(next) })}
            />
            <p className={s.note}>
              Население по Росстату
              {year ? ` на 1 января ${year} г.` : years.length ? " за разные годы" : " (год не указан)"}
              {kind === "okrug" && ", сумма по районам"}. Объекты по реестру.{" "}
              {full ? "Инфраструктура и работы" : "Работы"} в границах территории.
              {full &&
                " Площадь складов — оценка по всем этажам складов и холодильных складов. Если данных не хватает, показан прочерк."}
            </p>
          </>
        )}
      </Section>
    </>
  );
}
