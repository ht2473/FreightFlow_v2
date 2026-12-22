import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Guard } from "@/app/Guard";
import { $api } from "@/shared/api/client";
import { can, useMe } from "@/shared/auth";
import { ago, dateTime } from "@/shared/format";
import { Badge, Button, Modal, PageHeader, Section, Skeleton, TextField } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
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
  Probe: { At: string; Graph: number; Database: boolean; Routing: boolean; Worker: boolean; Delayed: number };
  Traffic: { Count: number; Client: number; Server: number; P50: number; P95: number; Series: number[] };
  Failed: { ID: number; Kind: string; At: string }[] | null;
  Incidents: Incident[] | null;
};
type Command = { action: "ack" | "mute" | "retry" | "check"; id: string; title: string; description: string };
const intervals = [
  [15, "15 мин"],
  [60, "Час"],
  [1440, "Сутки"],
  [10080, "Неделя"],
] as const;
const endpoint = "/admin/system/status";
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
  const [command, set] = useState<Command | null>(null);
  const [reason, write] = useState("");
  const [busy, lock] = useState(false);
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
  const last = useRef(new Set<string>());
  const d = q.data;
  useEffect(() => {
    if (!d) return;
    const next = new Set<string>();
    for (const i of d.Incidents ?? []) {
      if (!pending(i)) continue;
      const key = i.Component + i.Since;
      next.add(key);
      if (!last.current.has(key)) toast.error(impacts[i.Component]);
    }
    last.current = next;
  }, [d]);
  function open(c: Command) {
    write("");
    set(c);
  }
  async function submit() {
    if (!command || busy || !reason.trim()) return;
    lock(true);
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-FreightFlow-Action": "system" },
        body: JSON.stringify({ Action: command.action, ID: command.id, Reason: reason.trim() }),
      });
      if (!r.ok) throw Error();
      set(null);
      toast.success("Действие записано в журнал");
    } catch {
      toast.error("Действие не подтверждено. Проверьте состояние и права доступа.");
    } finally {
      lock(false);
      void q.refetch();
      void audit.refetch();
    }
  }
  if (!d)
    return q.isPending ? (
      <Skeleton height={120} />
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
  const summary = audit.data;
  const badSources = sources.data?.filter((v) => v.lastRun?.status === "failed");
  const elapsed = Math.max(1, Math.min(minutes, (Date.now() - Date.parse(d.Start)) / 60000));
  return (
    <>
      <PageHeader
        illustration="server"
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
          <a href="/admin/audit">Журнал аудита →</a>
        </div>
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
            <span>≈ {(t.Count / elapsed).toFixed(1)} в минуту</span>
            <span>4xx · {t.Client}</span>
            <span>5xx · {t.Server}</span>
            <span>p50 {percentile(t.P50)}</span>
            <span>p95 {percentile(t.P95)}</span>
          </div>
          <div className={s.chart} aria-hidden>
            {t.Series.map((n, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: позиция столбца соответствует постоянному интервалу шкалы
              <span key={`${minutes}-${j}`} title={`Запросов · ${n}`} style={{ height: `${(100 * n) / max}%` }} />
            ))}
          </div>
          <small>
            С момента запуска, без потока событий и опроса состояния. Для p50 и p95 указаны верхние границы интервалов.
          </small>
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
            {sources.data ? (
              <div className={s.row}>
                <span>Всего · {sources.data.length}</span>
                <span>
                  Загрузка с сервера разрешена · {sources.data.filter((v) => v.serverLoad === "allowed").length}
                </span>
                <span>Последняя загрузка с ошибкой · {badSources?.length}</span>
              </div>
            ) : (
              "Нет данных"
            )}
            {badSources?.map((v) => (
              <div className={s.row} key={v.code}>
                <a href={`/data?source=${encodeURIComponent(v.code)}`}>{v.title} →</a>
              </div>
            ))}
          </Section>
        )}
        <Section title="Последние ошибки" actions={<a href="/admin/audit">Открыть журнал →</a>}>
          {summary
            ? summary.items.length
              ? summary.items.map((v) => (
                  <div className={s.row} key={v.id}>
                    <span>{dateTime(v.at)}</span>
                    <b>{String(v.details.route ?? v.action)}</b>
                    <span>{String(v.details.code ?? "")}</span>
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
                  {impacts[i.Component]} · {dateTime(i.Since)} — {dateTime(i.Recovered ?? "")}
                </div>
              ))}
          </Section>
        )}
      </div>
      <Modal
        title={command?.title ?? ""}
        isOpen={!!command}
        onOpenChange={(v) => {
          if (!v && !busy) set(null);
        }}
        description={command?.description}
        actions={
          <>
            <Button isDisabled={busy} onPress={() => set(null)}>
              Отмена
            </Button>
            <Button variant="primary" isDisabled={busy || !reason.trim()} onPress={() => void submit()}>
              Подтвердить
            </Button>
          </>
        }
      >
        <TextField label="Причина" maxLength={150} value={reason} onChange={write} />
      </Modal>
    </>
  );
}
