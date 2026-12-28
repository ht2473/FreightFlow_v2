import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Guard } from "@/app/Guard";
import { domainLabel, freshnessLabel, loadMode } from "@/features/data/labels";
import { $api } from "@/shared/api/client";
import { can, useMe } from "@/shared/auth";
import { ago, dateTime } from "@/shared/format";
import { actionTitle } from "@/shared/names";
import { Badge, Button, PageHeader, Section, Skeleton } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import { type Command, Confirmation, endpoint, type Options, SystemControls } from "./SystemControls";
import s from "./system.module.css";

const impacts = {
  routing: "Маршруты и расчёты недоступны",
  worker: "Не подтверждена работа очереди",
  database: "Не удалось проверить базу",
  reports: "Задержка отчётов больше пяти минут",
};
type Incident = {
  Component: keyof typeof impacts;
  Since: string;
  Recovered: string | null;
  Acknowledged: string | null;
  MutedUntil: string | null;
};
type Status = {
  Version: string;
  Start: string;
  Used: number;
  Capacity: number;
  Heap: number;
  Probe: {
    At: string;
    Graph: number;
    Database: boolean;
    Routing: boolean;
    Worker: boolean;
    Delayed: number;
    Waiting: number;
    FreeMB: number;
    LongestSec: number;
  };
  Traffic: {
    Count: number;
    Client: number;
    Server: number;
    P50: number;
    P95: number;
    Series: number[];
    First: number;
    Coverage: number[];
    Modules: { Name: string; Count: number; Client: number; Server: number; P50: number; P95: number }[] | null;
  };
  HistoryAvailable: boolean;
  Days:
    | {
        Day: string;
        Minutes: number;
        Count: number;
        Errors: number;
        FreeMB: number;
        PeakWaiting: number;
        Version: string;
      }[]
    | null;
  Options: Options | null;
  MailConfigured: boolean;
  MailEnabled: boolean;
  Failed: { ID: number; Kind: string; At: string }[] | null;
  Incidents: Incident[] | null;
};
const intervals = [
  [15, "15 мин"],
  [60, "Час"],
  [1440, "Сутки"],
  [10080, "Неделя"],
] as const;

const pending = (i: Incident) =>
  !i.Recovered && !i.Acknowledged && (!i.MutedUntil || Date.parse(i.MutedUntil) <= Date.now());
const states: Record<string, string> = { running: "В работе", available: "В очереди", retryable: "Ждёт повтора" };

export function SystemPage() {
  return (
    <Guard permission="audit.view">
      <System />
    </Guard>
  );
}
function System() {
  const { data: me } = useMe();
  const manage = can(me, "settings.manage");
  const dataAccess = can(me, "data.manage");
  const [minutes, setMinutes] = useState<number>(60);
  const [command, open] = useState<Command | null>(null);

  const [live, toggle] = useState(true);
  const interval = live ? 30000 : false;
  const q = useQuery({
    queryKey: ["system", minutes],
    refetchInterval: interval,
    retry: 1,
    queryFn: async ({ signal }) => {
      const r = await fetch(endpoint + "?minutes=" + minutes, { signal, cache: "no-store" });
      if (!r.ok) throw Error();
      return (await r.json()) as Status;
    },
  });
  const audit = $api.useQuery(
    "get",
    "/admin/audit",
    { params: { query: { limit: 10, failures: true } } },
    { refetchInterval: interval },
  );
  const sources = $api.useQuery(
    "get",
    "/data/sources",
    {},
    { enabled: dataAccess, staleTime: 60000, refetchInterval: live ? 120000 : false },
  );
  const last = useRef<Set<string> | null>(null);
  const d = q.data;
  useEffect(() => {
    if (!d) return;
    const next = new Set<string>();
    for (const i of d.Incidents ?? []) {
      if (!pending(i)) continue;
      const key = i.Component + i.Since;
      next.add(key);
      if (last.current && !last.current.has(key)) toast.error(impacts[i.Component]);
    }
    last.current = next;
  }, [d]);
  const systemArt = "server";
  if (!d)
    return q.isPending ? (
      <>
        <PageHeader illustration={systemArt} title="Система" subtitle="Загружаем состояние служб…" />
        <Skeleton height={260} />
      </>
    ) : (
      <div role="alert">
        Состояние недоступно. <Button onPress={() => void q.refetch()}>Повторить</Button>
      </div>
    );
  const p = d.Probe,
    t = d.Traffic,
    incidents = d.Incidents ?? [];
  const stale = q.isError || Date.now() - Date.parse(p.At) > 90000;
  const active = incidents.filter((i) => !i.Recovered);
  const percentile = (v: number) => (!t.Count ? "—" : v < 0 ? "> 60 с" : `≤ ${v} мс`);
  const max = Math.max(1, ...t.Series);
  const start = Math.floor(q.dataUpdatedAt / 60000) - minutes + 1;
  const series = t.Series.map((count, i) => ({
    at: new Date((start + Math.floor((i * minutes) / t.Series.length)) * 60000).toISOString(),
    count,
    coverage: t.Coverage[i],
  }));
  const summary = audit.data;
  const sourceList = sources.data ?? [];
  const issues = sourceList
    .filter((v) => v.lastRun?.status === "failed" || v.freshness !== "fresh")
    .sort((a, b) => Number(b.lastRun?.status === "failed") - Number(a.lastRun?.status === "failed"));
  const elapsed = t.Coverage.reduce((n, x) => n + x, 0);
  const days = [...(d.Days ?? [])].reverse();
  function exportSummary() {
    if (!d) return;
    const report = {
      at: new Date(q.dataUpdatedAt).toISOString(),
      minutes,
      version: d.Version,
      start: d.Start,
      probe: d.Probe,
      used: d.Used,
      capacity: d.Capacity,
      heap: d.Heap,
      traffic: d.Traffic,
      days: d.Days,
      incidents: d.Incidents,
      jobs: summary ? { running: summary.activeJobs, waiting: summary.waitingJobs, retry: summary.retryJobs } : null,
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    link.download = `freightflow-diagnostics-${q.dataUpdatedAt}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <>
      <PageHeader
        illustration={systemArt}
        title="Система"
        subtitle={`Сборка ${d.Version} · запуск ${dateTime(d.Start)}`}
        actions={
          <>
            <Button size="sm" onPress={() => toggle(!live)}>
              {live ? "Приостановить просмотр" : "Возобновить просмотр"}
            </Button>
            {manage && (
              <Button
                size="sm"
                onPress={() =>
                  open({
                    action: "check",
                    id: "dependencies",
                    title: "Проверить компоненты",
                    description: "Проверка базы, очереди, расписаний и маршрутизации.",
                  })
                }
              >
                Проверить сейчас
              </Button>
            )}
          </>
        }
      />
      <div className={s.stack}>
        <div className={s.row} role="status">
          <Badge tone={stale ? "neutral" : active.length ? "crit" : "ok"}>
            {stale ? "Нет свежих замеров" : active.length ? `Отклонений · ${active.length}` : "Компоненты доступны"}
          </Badge>
          <span>
            Проверка {ago(p.At)} · {live ? "обновление каждые 30 с" : "просмотр на паузе"}
          </span>
          <Button size="sm" onPress={exportSummary}>
            Скачать сводку
          </Button>
          <a href="/admin/audit">Журнал аудита →</a>
        </div>
        {!d.HistoryAvailable && (
          <p role="status" className="notice">
            История на диске недоступна. Показываем имеющиеся замеры.
          </p>
        )}
        {active.length > 0 && (
          <Section title="Требуют внимания">
            {active.map((i) => {
              const id = `${i.Component}_${i.Since}`;
              return (
                <div key={id} className={s.row}>
                  <strong>{impacts[i.Component]}</strong>
                  <span>с {dateTime(i.Since)}</span>
                  {i.Acknowledged ? (
                    <span>Принят</span>
                  ) : (
                    manage && (
                      <Button
                        size="sm"
                        onPress={() =>
                          open({ id, action: "ack", title: "Принять инцидент", description: impacts[i.Component] })
                        }
                      >
                        Принять
                      </Button>
                    )
                  )}
                  {!i.Acknowledged &&
                    (pending(i) ? (
                      manage && (
                        <Button
                          size="sm"
                          onPress={() =>
                            open({
                              id,
                              action: "mute",
                              title: "Отключить на час",
                              description:
                                "Панель временно перестанет показывать всплывающие уведомления по этому инциденту.",
                            })
                          }
                        >
                          Тише на час
                        </Button>
                      )
                    ) : (
                      <span>Без уведомлений до {dateTime(i.MutedUntil ?? "")}</span>
                    ))}
                </div>
              );
            })}
          </Section>
        )}
        <div className={s.grid}>
          {[
            ["Память приложения", `${Math.round(d.Heap / 1048576)} МБ`, "Объекты в памяти Go"],
            ["База данных", p.Database ? `${d.Used} / ${d.Capacity}` : "Нет связи", "Занято соединений"],
            [
              "Маршрутизация",
              p.Routing ? "Доступна" : "Нет связи",
              p.Routing ? `Граф от ${dateTime(new Date(p.Graph * 1000).toISOString())}` : "Маршруты и сценарии",
            ],
            [
              "Обработчик",
              !p.Database ? "Нет данных" : p.Worker ? "Активен" : "Нет сигнала",
              "По данным очереди River",
            ],
          ].map(([label, v, h]) => (
            <div className={`card ${s.tile}`} key={label}>
              <span>{label}</span>
              <strong>{v}</strong>
              <small>{h}</small>
            </div>
          ))}
        </div>
        <Section
          title="Запросы"
          actions={
            <div className={s.row}>
              {intervals.map(([n, title]) => (
                <Button key={n} size="sm" variant={minutes === n ? "primary" : "default"} onPress={() => setMinutes(n)}>
                  {title}
                </Button>
              ))}
            </div>
          }
        >
          <div className={s.row}>
            <b>{t.Count} всего</b>
            <span>
              {elapsed
                ? `≈ ${(t.Count / elapsed).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} в минуту`
                : "Нет данных"}
            </span>
            <span>4xx · {t.Client}</span>
            <span>5xx · {t.Server}</span>
            <span>p50 {percentile(t.P50)}</span>
            <span>p95 {percentile(t.P95)}</span>
          </div>
          <div className={s.chart} aria-hidden>
            {series.map(({ at, count, coverage }) => (
              <span
                key={at}
                data-gap={!coverage}
                title={`${dateTime(at)} · ${coverage ? `Запросов · ${count} за ${coverage} мин` : "Нет данных"}`}
                style={{ height: coverage ? `${(100 * count) / max}%` : "100%" }}
              />
            ))}
          </div>
          <small>
            Замеры за {elapsed} из {minutes} мин. Пропуски отмечены штриховкой. p50 и p95 — верхние границы времени
            ответа.
          </small>
          <details className={s.history}>
            <summary className="disclosure">По разделам и дням</summary>
            <p>
              Поток событий и опрос состояния исключены. Дни сгруппированы по UTC. В сводке только завершённые минуты.
            </p>
            {t.Modules?.map((m) => (
              <div key={m.Name} className={s.row}>
                <b>{m.Name}</b>
                <span>Запросов · {m.Count}</span>
                <span>4xx · {m.Client}</span>
                <span>5xx · {m.Server}</span>
                <span>p50 {percentile(m.P50)}</span>
                <span>p95 {percentile(m.P95)}</span>
              </div>
            ))}
            {!t.Modules?.length && <p>Запросов за период нет</p>}
            <h3>Последние 31 день</h3>
            {days.length ? (
              days.map((day) => (
                <div className={s.row} key={day.Day}>
                  <b>{day.Day}</b>
                  <span>{day.Version}</span>
                  <span>{day.Minutes} мин</span>
                  <span>Запросов · {day.Count}</span>
                  <span>5xx · {day.Errors}</span>
                  <span>Макс. в очереди · {day.PeakWaiting}</span>
                  <span>Свободно · {day.FreeMB ? (day.FreeMB / 1024).toFixed(1) + " ГБ" : "—"}</span>
                </div>
              ))
            ) : (
              <p>Данные ещё не накоплены</p>
            )}
          </details>
        </Section>
        <Section
          title="Фоновые задания"
          actions={can(me, "reports.create") ? <a href="/reports?tab=schedules">Управление расписаниями →</a> : null}
        >
          {summary ? (
            <>
              <div className={s.row}>
                <b>В работе · {summary.activeJobs}</b>
                <span>Ожидают · {summary.waitingJobs}</span>
                <span>Повтор · {summary.retryJobs}</span>
                <span>Задержаны расписания · {p.Database ? p.Delayed : "—"}</span>
              </div>
              {p.LongestSec > 0 && (
                <div className={s.row}>
                  Самый долгий активный расчёт · {Math.floor(p.LongestSec / 60)} мин {p.LongestSec % 60} с
                </div>
              )}
              {summary.jobs?.map((j) => (
                <div className={s.row} key={j.kind + j.state}>
                  <span>{j.kind}</span>
                  <span>
                    {states[j.state] ?? j.state} · {j.count}
                  </span>
                  <span>Старейшее · {ago(j.oldest)}</span>
                </div>
              ))}
            </>
          ) : (
            <span>Нет сведений об очереди</span>
          )}
          {d.Failed?.map((j) => (
            <div className={s.row} key={j.ID}>
              <Badge tone="crit">Ошибка</Badge>
              {j.Kind} · № {j.ID} · {dateTime(j.At)}
              {manage && dataAccess && j.Kind === "search.reindex" && (
                <Button
                  size="sm"
                  onPress={() =>
                    open({
                      action: "retry",
                      id: String(j.ID),
                      title: "Повтор индексации",
                      description: `Задание № ${j.ID} вернётся в очередь обработки поискового индекса.`,
                    })
                  }
                >
                  Повторить
                </Button>
              )}
            </div>
          ))}
        </Section>
        {dataAccess && (
          <Section title="Источники" actions={<a href="/data">Все источники →</a>}>
            {sources.isError ? (
              <p role="status">Не удалось проверить источники</p>
            ) : sources.data ? (
              <>
                <div className={s.row}>
                  <b>Всего · {sourceList.length}</b>
                  {(["fresh", "stale", "never"] as const).map((f) => (
                    <span key={f}>
                      {freshnessLabel[f].label} · {sourceList.filter((v) => v.freshness === f).length}
                    </span>
                  ))}
                </div>
                <div className={s.row}>
                  <span>Разрешены на сервере · {sourceList.filter((v) => v.serverLoad === "allowed").length}</span>
                  <span>Внешняя сборка · {sourceList.filter((v) => v.serverLoad === "external").length}</span>
                  <span>Нет ключа · {sourceList.filter((v) => v.serverLoad === "missingKey").length}</span>
                  <span>
                    Последний запуск с ошибкой · {sourceList.filter((v) => v.lastRun?.status === "failed").length}
                  </span>
                </div>
                {issues.length > 0 && (
                  <details className={s.history}>
                    <summary className="disclosure">Требуют внимания · {issues.length}</summary>
                    <p>Сначала показаны ошибки последнего запуска. Дата относится к последней успешной загрузке.</p>
                    {issues.map((v) => (
                      <div key={v.code} className={s.source}>
                        <div>
                          <a href={`/data?source=${encodeURIComponent(v.code)}`}>{v.title} →</a>
                          <div>{v.domains.map((k) => domainLabel[k] ?? k).join(", ")}</div>
                        </div>
                        <div>
                          <div className={s.row}>
                            <Badge tone={freshnessLabel[v.freshness].tone}>{freshnessLabel[v.freshness].label}</Badge>
                            {v.lastRun?.status === "failed" && <Badge tone="crit">Ошибка</Badge>}
                          </div>
                          <div>
                            {v.lastSuccessAt ? dateTime(v.lastSuccessAt) + " · " : ""}
                            {loadMode(v)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </details>
                )}
              </>
            ) : (
              "Нет данных"
            )}
          </Section>
        )}
        <Section title="Последние ошибки" actions={<a href="/admin/audit">Открыть журнал →</a>}>
          {summary
            ? summary.items.length
              ? summary.items.map((v) => (
                  <div className={s.row} key={v.id}>
                    <span>{dateTime(v.at)}</span>
                    <b>{String(v.details.route ?? actionTitle(v.action))}</b>
                    <span>{String(v.details.code ?? "")}</span>
                    {typeof v.details.module === "string" && <span>{v.details.module}</span>}
                    {typeof v.details.version === "string" && <span>{v.details.version}</span>}
                    {typeof v.details.durationMs === "number" && <span>{v.details.durationMs} мс</span>}
                    <a href={`/admin/audit?request=${v.id}`}>{v.entityId || v.id} →</a>
                  </div>
                ))
              : "Ошибок в журнале нет"
            : "Нет данных"}
        </Section>
        {incidents.some((i) => i.Recovered) && (
          <Section title="Восстановлено">
            {incidents
              .filter((i) => i.Recovered)
              .map((i) => (
                <div className={s.row} key={i.Component + i.Since}>
                  {impacts[i.Component]} · {dateTime(i.Since)} — {dateTime(i.Recovered ?? "")} ·{" "}
                  {Math.max(1, Math.ceil((Date.parse(i.Recovered ?? "") - Date.parse(i.Since)) / 1000))} с
                </div>
              ))}
          </Section>
        )}
        {manage && d.Options && (
          <SystemControls
            key={d.Options.Revision}
            options={d.Options}
            open={open}
            mail={d.MailConfigured}
            subscribed={d.MailEnabled}
          />
        )}
      </div>
      {command && (
        <Confirmation
          command={command}
          onClose={() => open(null)}
          onSuccess={() => {
            void q.refetch();
            void audit.refetch();
          }}
        />
      )}
    </>
  );
}
