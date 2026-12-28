import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Guard } from "@/app/Guard";
import { $api } from "@/shared/api/client";
import { ago, num } from "@/shared/format";
import {
  type CheckSummary,
  compareDays,
  concerns,
  dayLabel,
  useDates,
  useRegistry,
  useSnapshot,
} from "@/shared/registry";
import { Badge, Button, PageHeader, Section, Select, Skeleton, TextField, tableClass } from "@/shared/ui";
import s from "./data.module.css";
import { freshnessLabel } from "./labels";

export function QualityPage() {
  return (
    <Guard permission="data.manage">
      <Quality />
    </Guard>
  );
}
function Quality() {
  const dates = useDates();
  const sources = $api.useQuery("get", "/data/sources", {});
  const checks = useRegistry<CheckSummary>("checks");
  const [only, setOnly] = useState(true);
  const [filter, setFilter] = useState("Все замечания");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(12);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const days = dates.data ?? [];
  const to = end || days.at(-1);
  const from = start || days.filter((d) => to && d < to).at(-1);
  const last = useSnapshot(to),
    first = useSnapshot(from);
  const issues = useMemo(() => concerns(last.data ?? []), [last.data]);
  const changes = useMemo(
    () => (first.data && last.data ? compareDays(first.data, last.data) : []),
    [first.data, last.data],
  );
  const list = sources.data ?? [];
  const flagged = list.filter(
    (row) => row.freshness !== "fresh" || row.lastRun?.status === "failed" || checks.data?.[row.code]?.failed,
  );
  const found = issues.filter(
    ({ row, notes }) =>
      (filter === "Все замечания" || notes.includes(filter)) &&
      [row.name, row.address, row.source].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  const options = days.map((d) => ({ id: d, label: dayLabel(d) }));
  const error = [sources, dates, checks, last, first].find((q) => q.isError);
  const waiting = sources.isPending || checks.isPending;
  return (
    <>
      <PageHeader
        title="Качество данных"
        illustration="quality"
        actions={
          <Link className="btn btn-sm" to="/data">
            Управление загрузками
          </Link>
        }
      />
      {error && (
        <div role="alert" className="notice notice-error">
          Не все данные доступны. <Button onPress={() => void error.refetch()}>Повторить</Button>
        </div>
      )}
      <Section
        title="Источники"
        description="Проверки последней завершённой загрузки с изменениями или ошибкой. Откройте источник, чтобы посмотреть журнал и повторить загрузку."
        actions={<Button onPress={() => setOnly(!only)}>{only ? "Все источники" : "Только с замечаниями"}</Button>}
      >
        {waiting ? (
          <Skeleton height={280} />
        ) : (
          <>
            <p className={s.stat}>
              {flagged.length} из {list.length} требуют внимания
            </p>
            {(only ? flagged : list).length > 0 && (
              <table className={tableClass} data-cards="">
                <thead>
                  <tr>
                    <th>Источник</th>
                    <th>Актуальность</th>
                    <th>Последний успех</th>
                    <th>Проверки пройдены</th>
                  </tr>
                </thead>
                <tbody>
                  {(only ? flagged : list).map((row) => {
                    const check = checks.data?.[row.code],
                      f = freshnessLabel[row.freshness];
                    return (
                      <tr key={row.code}>
                        <td>
                          <Link to="/data" search={{ source: row.code }}>
                            {row.title}
                          </Link>
                        </td>
                        <td data-label="Актуальность">
                          <Badge tone={f.tone}>{f.label}</Badge>
                        </td>
                        <td data-label="Последний успех">{row.lastSuccessAt ? ago(row.lastSuccessAt) : "—"}</td>
                        <td data-label="Пройдено">
                          {check ? (
                            <Badge tone={check.critical ? "crit" : check.failed ? "warn" : "ok"}>
                              {check.total - check.failed} из {check.total}
                            </Badge>
                          ) : (
                            "Нет проверок"
                          )}{" "}
                          {row.lastRun?.status === "failed" && <Badge tone="crit">Ошибка загрузки</Badge>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </>
        )}
      </Section>
      {!waiting && (
        <>
          <Section
            title="История реестра"
            description="Срез на конец дня по Москве, за сегодня — на момент запроса. В списке только дни изменений."
          >
            {days.length === 0 ? (
              <p>Нет доступных снимков</p>
            ) : (
              <div className={s.filters}>
                {days.length > 1 && (
                  <Select
                    label="Начало"
                    options={options.filter((o) => to && o.id < to)}
                    value={from ?? ""}
                    onChange={setStart}
                  />
                )}
                <Select
                  label="Снимок"
                  options={days.length > 1 ? options.slice(1) : options}
                  value={to ?? ""}
                  onChange={(v) => {
                    setEnd(v);
                    setStart("");
                  }}
                />
              </div>
            )}
            {last.data && (
              <p className={s.stat}>
                Активных объектов · {num(last.data.length)}{" "}
                {first.data && <> · Изменений за период · {num(changes.length)}</>}
              </p>
            )}
            {days.length === 1 && <p className="muted">Сравнение появится после изменений в другой день.</p>}
            {changes.length > 0 && (
              <details>
                <summary>Посмотреть изменения</summary>
                <ul>
                  {changes.map(({ row, note }) => (
                    <li key={row.id}>
                      {row.name || row.address || row.id} · {note}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Section>
          <Section
            title="Проверка объектов"
            description="Возможный дубль — объекты одного типа с одинаковым названием в пределах 30 м. Совпадения проверяет редактор. Объекты не объединяются автоматически."
          >
            <div className={s.filters}>
              <Select
                label="Замечание"
                value={filter}
                options={["Все замечания", ...new Set(issues.flatMap((i) => i.notes))].map((id) => ({ id, label: id }))}
                onChange={(v) => {
                  setFilter(v);
                  setLimit(12);
                }}
              />
              <TextField
                label="Название, адрес или источник"
                value={query}
                onChange={(v) => {
                  setQuery(v);
                  setLimit(12);
                }}
              />
            </div>
            {last.isFetching ? (
              <Skeleton />
            ) : (
              last.data && (
                <>
                  <p className={s.stat}>Найдено · {num(found.length)}</p>
                  {found.slice(0, limit).map(({ row, notes, matches }) => (
                    <div key={row.id} className={s.problem}>
                      <div>
                        <Link to="/facilities/$facilityId" params={{ facilityId: row.id }}>
                          {row.name || row.address || row.id}
                        </Link>
                        <p className="muted">
                          {row.source} · {row.address}
                        </p>
                      </div>
                      <div>
                        {notes.join(" · ")}{" "}
                        {matches.map((id) => (
                          <Link
                            className="btn btn-sm"
                            key={id}
                            to="/facilities/compare"
                            search={{ ids: row.id + "," + id }}
                          >
                            Сравнить
                          </Link>
                        ))}
                      </div>
                    </div>
                  ))}
                  {found.length > limit && <Button onPress={() => setLimit(limit + 30)}>Показать ещё</Button>}
                </>
              )
            )}
          </Section>
        </>
      )}
    </>
  );
}
