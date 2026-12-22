import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useState } from "react";
import { num } from "@/shared/format";
import { Button, cellClass, Select, tableClass } from "./index";
import s from "./SummaryTable.module.css";

type Column<T> = {
  title: string;
  numeric?: boolean;
  digits?: number;
  value: (row: T) => string | number | null;
};

const byName = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

/** Небольшие сводки без пагинации. Сортируем исходные числа до округления. */
export function SummaryTable<T>({
  label,
  rows,
  rowKey,
  columns,
}: {
  label: string;
  rows: readonly T[];
  rowKey: (row: T) => string;
  columns: Column<T>[];
}) {
  const [sort, setSort] = useState<{ index: number; desc: boolean } | null>(null);
  const active = sort && columns[sort.index];
  const ordered =
    active && sort
      ? [...rows].sort((a, b) => {
          const x = active.value(a),
            y = active.value(b);
          if (x === null || y === null) return Number(x === null) - Number(y === null);
          const cmp = typeof x === "number" && typeof y === "number" ? x - y : byName.compare(String(x), String(y));
          return sort.desc ? -cmp : cmp;
        })
      : rows;
  function select(index: number) {
    setSort({ index, desc: sort?.index === index ? !sort.desc : Boolean(columns[index]?.numeric) });
  }
  if (!rows.length) return <p className="muted">Нет записей</p>;
  return (
    <div className={s.wrap}>
      {rows.length > 1 && (
        <div className={s.controls}>
          <Select
            label="Сортировка"
            value={sort ? String(sort.index) : "default"}
            options={[
              { id: "default", label: "Исходный порядок" },
              ...columns.map((col, i) => ({ id: String(i), label: col.title })),
            ]}
            onChange={(id) => (id === "default" ? setSort(null) : select(Number(id)))}
          />
          {sort && (
            <Button
              aria-label={sort.desc ? "Сортировать по возрастанию" : "Сортировать по убыванию"}
              onPress={() => select(sort.index)}
            >
              {sort.desc ? <ArrowDown size={16} aria-hidden /> : <ArrowUp size={16} aria-hidden />}
            </Button>
          )}
        </div>
      )}
      <table className={`${tableClass} ${s.summary}`} data-cards="" aria-label={label}>
        <thead>
          <tr>
            {columns.map((col, i) => {
              const current = sort?.index === i;
              const Icon = current ? (sort.desc ? ArrowDown : ArrowUp) : ArrowUpDown;
              return (
                <th
                  key={col.title}
                  scope="col"
                  className={col.numeric ? cellClass.right : undefined}
                  aria-sort={current ? (sort.desc ? "descending" : "ascending") : undefined}
                >
                  {rows.length > 1 ? (
                    <button type="button" onClick={() => select(i)}>
                      {col.title}
                      <Icon size={13} aria-hidden />
                    </button>
                  ) : (
                    col.title
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {ordered.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((col, i) => {
                const value = col.value(row);
                return (
                  <td
                    key={col.title}
                    data-label={i ? col.title : undefined}
                    className={col.numeric ? `${cellClass.right} num` : undefined}
                  >
                    {typeof value === "number" ? num(value, col.digits ?? 0) : (value ?? "—")}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
