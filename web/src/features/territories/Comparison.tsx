import { Link } from "@tanstack/react-router";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import type { Schemas } from "@/shared/api/client";
import { dateTime, num } from "@/shared/format";
import { Button, Section, Select } from "@/shared/ui";
import { NumberField } from "@/shared/ui/fields";
import t from "../facilities/facilities.module.css";
import { districtName } from "./search";
import { supply } from "./supply";
import s from "./territories.module.css";

type Row = Schemas["TerritoryRow"];
const label = (r: Row) => (r.kind === "district" ? districtName(r.name) : (r.shortName ?? r.name));
const fmt = (n: number | undefined, digits = 0) => (n === undefined ? "—" : num(n, digits));

export function Comparison({
  all,
  selected,
  change,
  received,
}: {
  all: Row[];
  selected: Row[];
  change: (ids: string[]) => void;
  received: number;
}) {
  const [norm, setNorm] = useState<number | null>(null);
  const [actual, setActual] = useState<Record<string, number | null>>({});
  const ids = selected.map((r) => r.id);
  const available = all.find((r) => !ids.includes(r.id));
  const values = selected.map((r) => ({ row: r, ...supply(r, norm, actual[r.id]) }));
  const lines: [string, (v: (typeof values)[number]) => string][] = [
    [
      "Население на 1 января, чел.",
      ({ row: r }) =>
        r.population === undefined ? "—" : `${num(r.population)} (${r.populationYear ?? "год неизвестен"})`,
    ],
    ["Площадь, км²", ({ row: r }) => num(r.areaKm2, 1)],
    ["Объекты логистики", ({ row: r }) => num(r.facilities)],
    ["Объекты на 1 000 жителей", (v) => fmt(v.facilities, 2)],
    ["Точки инфраструктуры", ({ row: r }) => num(r.poi)],
    ["Активные работы", ({ row: r }) => num(r.worksActive)],
    [
      "Склады с оценкой площади",
      ({ row: r }) => (r.warehouses === undefined ? "—" : `${fmt(r.estimatedWarehouses)} из ${num(r.warehouses)}`),
    ],
    [
      "Складская площадь в расчёте, м²",
      (v) =>
        v.area === undefined
          ? "Нет полной оценки"
          : `${num(v.area)} · ${actual[v.row.id] != null ? "введено" : "модель"}`,
    ],
    ["На 1 000 жителей, м²", (v) => fmt(v.perThousand, 1)],
    ["Потребность, м²", (v) => fmt(v.target, 1)],
    ["Дефицит, м²", (v) => fmt(v.deficit, 1)],
  ];
  return (
    <Section
      title={all[0]?.kind === "district" ? "Сравнение районов" : "Сравнение округов"}
      description={`Данные получены ${dateTime(new Date(received).toISOString())}. Год сведений Росстата указан рядом с населением.`}
      actions={
        <Button size="sm" onPress={() => change([])}>
          <X size={15} aria-hidden />
          Закрыть сравнение
        </Button>
      }
    >
      <div className={s.picks}>
        {selected.map((r, i) => (
          <div className={s.pick} key={r.id}>
            <Select
              label={`Территория ${i + 1}`}
              value={r.id}
              options={all
                .filter((v) => v.id === r.id || !ids.includes(v.id))
                .map((v) => ({ id: v.id, label: label(v) }))
                .sort((a, b) => a.label.localeCompare(b.label, "ru"))}
              onChange={(next) => change(ids.map((id) => (id === r.id ? next : id)))}
            />
            {selected.length > 2 && (
              <Button aria-label={`Убрать ${label(r)}`} onPress={() => change(ids.filter((id) => id !== r.id))}>
                <X size={15} aria-hidden />
              </Button>
            )}
          </div>
        ))}
        {available && ids.length < 4 && (
          <Button onPress={() => change([...ids, available.id])}>
            <Plus size={15} aria-hidden />
            Добавить территорию
          </Button>
        )}
      </div>
      <div className={s.target}>
        <NumberField
          label="Целевая площадь на 1 000 жителей"
          minValue={0}
          step={0.1}
          unit="м²"
          value={norm}
          onChange={setNorm}
        />
        <p className={s.note}>
          Введите свою цель для расчёта потребности. Дефицит — сколько не хватает до цели с учётом населения. Прочерк
          означает, что для расчёта не хватает данных.
        </p>
      </div>
      <details className={s.override}>
        <summary>Уточнить площадь складов и посмотреть методику</summary>
        <p className={s.note}>
          Учитываем действующие склады и холодильные склады реестра. По контурам OpenStreetMap оцениваем площадь всех
          этажей. Если этажность неизвестна, берём один этаж. Полезная площадь может быть меньше. Если хотя бы для
          одного склада нет оценки, введите суммарную площадь по территории. Для возврата к модели очистите поле.
        </p>
        <div className={s.picks}>
          {selected.map((r) => (
            <NumberField
              key={r.id}
              label={`${label(r)}, всего м²`}
              minValue={0}
              value={actual[r.id] ?? null}
              onChange={(v) => setActual({ ...actual, [r.id]: v })}
            />
          ))}
        </div>
        <p className={s.note}>
          Данные ручного ввода действуют только в этом сравнении. Используйте одну методику для всех территорий.
          Потребность равна цели, умноженной на население и делённой на 1 000. Отсутствие складов в реестре считаем
          нулём. Реестр может быть неполным.
        </p>
      </details>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: горизонтальная прокрутка с клавиатуры */}
      <section className={s.matrix} aria-label="Сравнение показателей" tabIndex={0}>
        <table className={t.table} aria-label="Сравнение территорий">
          <thead>
            <tr>
              <th scope="col">Показатель</th>
              {selected.map((r) => (
                <th className={t.right} scope="col" key={r.id}>
                  <Link to="/territories/$territoryId" params={{ territoryId: r.id }}>
                    {label(r)}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(([name, cell]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {values.map((v) => (
                  <td className={`num ${t.right}`} key={v.row.id}>
                    {cell(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Section>
  );
}
