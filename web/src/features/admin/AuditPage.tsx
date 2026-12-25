import { useInfiniteQuery } from "@tanstack/react-query";
import {
  Activity,
  CircleAlert,
  Clock3,
  Download,
  ListTodo,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
} from "lucide-react";
import { useState } from "react";
import { Guard } from "@/app/Guard";
import { fetchClient, type Schemas } from "@/shared/api/client";
import { actionTitle, auditActions } from "@/shared/names";
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Modal,
  PageHeader,
  Section,
  Select,
  Skeleton,
  tableClass,
} from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import s from "./admin.module.css";

type AuditRecord = Schemas["AuditRecord"];

export function AuditPage() {
  return (
    <Guard permission="audit.view">
      <AuditLog />
    </Guard>
  );
}

const groups: Record<string, string> = {
  system: "Система",
  notification: "Уведомления",
  auth: "Вход и безопасность",
  user: "Пользователи",
  token: "Токены API",
  data: "Загрузки",
  workspace: "Рабочие пространства",
  scenario: "Сценарии",
  report: "Отчёты",
  report_schedule: "Расписания",
  export: "Выгрузки",
  http: "Ошибки сервера",
  delivery: "Доставка",
  mail: "Почта",
  facility: "Объекты",
  site_selection: "Локации",
  alert_rule: "Правила",
  alert: "Алерты",
  webhook: "Вебхуки",
  index: "Индексы",
  resilience: "Устойчивость",
};
const groupOptions = [
  { id: "all", label: "Все разделы" },
  ...Object.entries(groups).map(([id, label]) => ({ id, label })),
];
const time = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "short", timeStyle: "medium" });
const stamp = (at: string) => time.format(new Date(at));
const actor = (r: AuditRecord) =>
  r.actorLabel || String(r.details.email || (r.action.startsWith("auth.") ? "Без авторизации" : "Система"));
const empty = { actorId: "", group: "all", action: "all", query: "", since: "", until: "", failures: false };
function day(value: string, next = false) {
  if (!value) return undefined;
  return new Date(Date.parse(`${value}T00:00:00+03:00`) + (next ? 86400000 : 0)).toISOString();
}
function csvCell(value: string) {
  const text = /^[\s]*[=+@-]/.test(value) ? `'${value}` : value;
  return `"${text.replaceAll('"', '""')}"`;
}

function AuditLog() {
  const [filters, setFilters] = useState(() => {
    const id = new URLSearchParams(location.search).get("actorId") ?? "";
    return {
      ...empty,
      query: new URLSearchParams(location.search).get("request")?.slice(0, 160) ?? "",
      actorId: /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) ? id : "",
    };
  });
  const [search, setSearch] = useState(filters.query);
  const [live, setLive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<AuditRecord | null>(null);
  const invalid = !!(filters.since && filters.until && filters.since > filters.until);
  const update = (patch: Partial<typeof empty>) => setFilters((prev) => ({ ...prev, ...patch }));
  const query = {
    actorId: filters.actorId || undefined,
    q: filters.query.trim() || undefined,
    action: filters.action === "all" ? undefined : filters.action,
    group: filters.group === "all" ? undefined : filters.group,
    since: day(filters.since),
    until: day(filters.until, true),
    failures: filters.failures,
  };
  const read = async (cursor?: string, signal?: AbortSignal, limit = 50) => {
    const { data, error } = await fetchClient.GET("/admin/audit", {
      params: { query: { ...query, cursor, limit } },
      signal,
    });
    if (error || !data) throw error ?? new Error("Нет ответа");
    return data;
  };
  const log = useInfiniteQuery({
    queryKey: ["get", "/admin/audit", query],
    enabled: !invalid,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => read(pageParam, signal),
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: live ? 30000 : false,
  });
  const summary = log.data?.pages[0];
  const items = log.data?.pages.flatMap((p) => p.items) ?? [];
  const actions = [
    { id: "all", label: "Все действия" },
    ...auditActions
      .filter((a) => filters.group === "all" || a.startsWith(`${filters.group}.`))
      .map((id) => ({ id, label: actionTitle(id) })),
  ];
  async function download(json = false) {
    setSaving(true);
    try {
      let cursor: string | undefined;
      const records: AuditRecord[] = [];
      const rows = [
        [
          "Время (МСК)",
          "Инициатор",
          "Действие",
          "Код",
          "Тип",
          "Объект",
          "IP",
          "ID события",
          "ID инициатора",
          "Браузер",
          "Подробности",
        ],
      ];
      do {
        const page = await read(cursor, undefined, 200);
        if (json) records.push(...page.items);
        for (const r of page.items)
          rows.push([
            stamp(r.at),
            actor(r),
            actionTitle(r.action),
            r.action,
            r.entityType,
            r.entityId,
            r.ip ?? "",
            r.id,
            r.actorId ?? "",
            r.userAgent ?? "",
            JSON.stringify(r.details),
          ]);
        if (rows.length > 10001) {
          toast.error("Больше 10 000 событий. Сузьте период выгрузки.");
          return;
        }
        cursor = page.nextCursor;
      } while (cursor);
      const url = URL.createObjectURL(
        json
          ? new Blob([JSON.stringify(records)], { type: "application/json" })
          : new Blob(["\ufeff", rows.map((row) => row.map(csvCell).join(";")).join("\r\n")], {
              type: "text/csv;charset=utf-8",
            }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `audit-${new Date().toISOString().slice(0, 10)}.${json ? "json" : "csv"}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch {
      toast.error("Не удалось выгрузить журнал");
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <PageHeader
        illustration="ledger"
        title="Журнал аудита"
        subtitle="Московское время"
        actions={
          <>
            <Button onPress={() => void log.refetch()} isDisabled={log.isFetching || invalid}>
              <RefreshCw size={15} aria-hidden />
              Обновить
            </Button>
            <Button onPress={() => void download()} isDisabled={saving || !items.length || invalid}>
              <Download size={15} aria-hidden />
              {saving ? "Выгрузка…" : "Скачать CSV"}
            </Button>
            <Button onPress={() => void download(true)} isDisabled={saving || !items.length || invalid}>
              <Download size={15} aria-hidden /> Скачать JSON
            </Button>
          </>
        }
      />
      <section className={s.stats} aria-label="Сводка системы">
        {(
          [
            ["События за 24 ч", summary?.events24h, Activity],
            ["Ошибки за 24 ч", summary?.failures24h, CircleAlert],
            ["Задачи в работе", summary?.activeJobs, ListTodo],
            ["В очереди", summary?.waitingJobs, Clock3],
            ["Ждут повтора", summary?.retryJobs, RotateCcw],
          ] as const
        ).map(([title, count, Icon]) => (
          <div key={title} className="card">
            <span className={s.statLabel}>
              <Icon size={16} aria-hidden />
              {title}
            </span>
            <b>{count ?? "—"}</b>
          </div>
        ))}
      </section>
      <details className={`card ${s.queue}`}>
        <summary className="disclosure">Фоновые задачи · текущее состояние</summary>
        {!summary ? (
          "Сводка недоступна"
        ) : !summary.jobs?.length ? (
          "Нет активных или ожидающих задач"
        ) : (
          <ul>
            {summary.jobs.map((j) => (
              <li key={j.kind + j.state}>
                <b>{j.kind}</b> ·{" "}
                {(
                  {
                    running: "в работе",
                    available: "в очереди",
                    retryable: "ждут повтора",
                    pending: "ожидают",
                    scheduled: "по расписанию",
                  } as Record<string, string>
                )[j.state] ?? j.state}{" "}
                · {j.count} шт. · первая с {stamp(j.oldest)} МСК
              </li>
            ))}
          </ul>
        )}
      </details>
      <div className={s.quick}>
        {[1, 7, 30].map((days) => (
          <Button
            key={days}
            size="sm"
            onPress={() => {
              const msk = Date.now() + 10800000;
              update({
                since: new Date(msk - (days - 1) * 86400000).toISOString().slice(0, 10),
                until: new Date(msk).toISOString().slice(0, 10),
              });
            }}
          >
            {days === 1 ? "Сегодня" : days + " дней"}
          </Button>
        ))}
        {filters.actorId && (
          <Button size="sm" onPress={() => update({ actorId: "" })}>
            Убрать фильтр по инициатору · {items[0]?.actorLabel || filters.actorId.slice(0, 8)}
          </Button>
        )}
        {log.dataUpdatedAt > 0 && (
          <span className={s.muted}>Обновлено {stamp(new Date(log.dataUpdatedAt).toISOString())}</span>
        )}
      </div>
      <Section flush>
        <div className={s.auditFilters}>
          <form
            className={s.find}
            onSubmit={(e) => {
              e.preventDefault();
              update({ query: search });
            }}
          >
            <div className={s.findInput}>
              <Search size={15} aria-hidden />
              <input
                className="input"
                type="search"
                maxLength={160}
                placeholder="Имя, IP или ID"
                title="Поиск по имени, почте, IP, коду или ID"
                aria-label="Поиск в журнале"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (!e.target.value) update({ query: "" });
                }}
              />
            </div>
            <Button type="submit" variant="primary">
              Найти
            </Button>
          </form>
          <Select
            label="Раздел"
            options={groupOptions}
            value={filters.group}
            onChange={(group) => update({ group, action: "all" })}
          />
          <Select label="Действие" options={actions} value={filters.action} onChange={(action) => update({ action })} />
          <div className={s.dates}>
            <label className="label">
              С
              <input
                className="input"
                type="date"
                value={filters.since}
                onChange={(e) => update({ since: e.target.value })}
              />
            </label>
            <label className="label">
              По
              <input
                className="input"
                type="date"
                value={filters.until}
                onChange={(e) => update({ until: e.target.value })}
              />
            </label>
          </div>
          <div className={s.auditButtons}>
            <Checkbox isSelected={filters.failures} onChange={(failures) => update({ failures })}>
              Только ошибки
            </Checkbox>
            <Checkbox isSelected={live} onChange={setLive}>
              Обновлять каждые 30 с
            </Checkbox>
            <Button
              variant="ghost"
              onPress={() => {
                setFilters(empty);
                setSearch("");
              }}
            >
              Сбросить
            </Button>
            <span className={s.count} role="status">
              Показано {items.length}
              {log.isFetching ? " · обновление…" : ""}
            </span>
          </div>
        </div>
        {invalid ? (
          <p role="alert" className={s.pad}>
            Начальная дата позже конечной.
          </p>
        ) : log.isPending ? (
          <div className={s.pad}>
            <Skeleton height={60} />
          </div>
        ) : log.isError ? (
          <p role="alert" className={s.pad}>
            Не удалось загрузить журнал. Повторите запрос.
          </p>
        ) : !items.length ? (
          <EmptyState illustration="audit" icon={<ScrollText size={20} />} title="Записей нет">
            Измените условия поиска.
          </EmptyState>
        ) : (
          <table className={tableClass} data-cards="" aria-label="События">
            <thead>
              <tr>
                <th>Время</th>
                <th>Кто</th>
                <th>Действие</th>
                <th>Объект</th>
                <th>IP</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} className={s.clickable} onClick={() => setSelected(r)}>
                  <td className={s.nowrap}>{stamp(r.at)}</td>
                  <td data-label="Кто" className={s.actor}>
                    {actor(r)}
                  </td>
                  <td>
                    <button className={s.eventButton} type="button" onClick={() => setSelected(r)}>
                      <Badge tone={r.action.endsWith("failed") ? "crit" : "info"} plain>
                        {actionTitle(r.action)}
                      </Badge>
                    </button>
                  </td>
                  <td data-label="Объект" className={s.muted}>
                    {r.entityType ? `${r.entityType} ${r.entityId.slice(0, 8)}` : "—"}
                  </td>
                  <td data-label="IP" className={s.mono}>
                    {r.ip || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {log.hasNextPage && (
          <div className={s.more}>
            <Button onPress={() => void log.fetchNextPage()} isDisabled={log.isFetching}>
              Показать ещё
            </Button>
          </div>
        )}
      </Section>
      <Modal
        isOpen={!!selected}
        onOpenChange={(open) => !open && setSelected(null)}
        title={selected ? actionTitle(selected.action) : ""}
        description={selected ? `${stamp(selected.at)} МСК` : undefined}
        actions={
          <>
            {selected?.actorId && (
              <Button
                onPress={() => {
                  setFilters({ ...empty, actorId: selected.actorId ?? "" });
                  setSearch("");
                  setSelected(null);
                }}
              >
                Все действия инициатора
              </Button>
            )}
            {selected?.ip && (
              <Button
                onPress={() => {
                  const query = selected.ip ?? "";
                  setFilters({ ...empty, query });
                  setSearch(query);
                  setSelected(null);
                }}
              >
                Поиск по IP
              </Button>
            )}
            {selected?.entityId && (
              <Button
                onPress={() => {
                  const query = selected.entityId;
                  setFilters({ ...empty, query });
                  setSearch(query);
                  setSelected(null);
                }}
              >
                История объекта
              </Button>
            )}
            <Button onPress={() => setSelected(null)}>Закрыть</Button>
          </>
        }
      >
        {selected && (
          <dl className={s.details}>
            <dt>Кто</dt>
            <dd>{actor(selected)}</dd>
            <dt>ID события</dt>
            <dd className={s.mono}>{selected.id}</dd>
            <dt>Код</dt>
            <dd className={s.mono}>{selected.action}</dd>
            <dt>Объект</dt>
            <dd className={s.mono}>{selected.entityType ? `${selected.entityType} / ${selected.entityId}` : "—"}</dd>
            <dt>IP</dt>
            <dd>{selected.ip ?? "—"}</dd>
            <dt>Браузер</dt>
            <dd>{selected.userAgent || "—"}</dd>
            <dt>Подробности</dt>
            <dd>
              <pre className={s.json}>{JSON.stringify(selected.details, null, 2)}</pre>
            </dd>
          </dl>
        )}
      </Modal>
    </>
  );
}
