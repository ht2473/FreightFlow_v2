import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { CalendarDays, ChevronLeft, ChevronRight, History, Plus, Reply, Send } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { problemMessage } from "@/shared/api/client";
import { dateTime } from "@/shared/format";
import { Badge, Button, Checkbox, Modal, Select, Skeleton, TextArea, TextField } from "@/shared/ui";
import { Tabs } from "@/shared/ui/navigation";
import { useCompact } from "@/shared/useCompact";
import { base, freshness, type Member, type Publication, request, type Space } from "./api";
import {
  type Board,
  type Card,
  changeLabels,
  emptyCard,
  isMapLink,
  localLink,
  monthGrid,
  priorities,
  type Revision,
  type Submit,
  statuses,
  viewSummary,
  visibleTasks,
} from "./project";
import s from "./workspaces.module.css";

type Props = {
  board: Board;
  members: Member[];
  publications: Publication[];
  userId: string;
  space: Space;
  team: ReactNode;
  path: string;
  submit: Submit;
  pending: boolean;
  resource?: string;
  dismissResource: () => void;
};
const lanes = ["todo", "doing", "done"] as const;
const moscowDay = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
const dueDate = (iso: string) => iso.split("-").reverse().join(".");
const label = (c: Card) => c.title || c.body.slice(0, 100);
const subtitle = (c: Card) =>
  [c.status && statuses[c.status], c.priority && priorities[c.priority], c.due && dueDate(c.due)]
    .filter(Boolean)
    .join(" · ");
const blank = "—";
const emptyMessage = { body: "", mention: blank };
const memberOptions = (members: Member[]) => members.map((m) => ({ id: m.id, label: m.name }));

export function ProjectContent(props: Props) {
  const { board, members, publications, team, userId, submit, resource, pending, space, path, dismissResource } = props;
  const edit = board.project.role !== "reader";
  const { focus } = useSearch({ from: "/workspaces" });
  const [tab, setTab] = useState(
    resource || focus === "materials" || focus === "review" ? "materials" : focus === "chat" ? "chat" : "tasks",
  );
  const [pendingOnly, filterDecisions] = useState(focus === "review");
  const [scope, setScope] = useState(focus === "late" ? "late" : focus === "mine" ? "active" : "all");
  const [lane, setLane] = useState("all");
  const [limits, setLimits] = useState<Record<string, number>>({});
  function page(items: Revision[], key: string) {
    return items.slice(0, limits[key] ?? 12);
  }
  function load(items: Revision[], key: string) {
    const n = limits[key] ?? 12;
    return n < items.length ? (
      <Button size="sm" onPress={() => setLimits({ ...limits, [key]: n + 20 })}>
        Показать ещё · {items.length - n}
      </Button>
    ) : null;
  }
  const [draft, setDraft] = useState<{ kind: Card["kind"]; entry?: Revision } | undefined>(
    resource && edit ? { kind: "material" } : undefined,
  );
  const [history, show] = useState<string>();
  const [decision, decide] = useState<Revision>();
  const [answer, reply] = useState<Revision>();
  const [messageDraft, setMessageDraft] = useState(emptyMessage);
  const [mine, filter] = useState(focus === "mine" || focus === "late");
  const [query, search] = useState("");
  const [day, pick] = useState(moscowDay);
  const [month, changeMonth] = useState(day.slice(0, 7));
  const entries = board.cards;
  const today = moscowDay();
  const tasks = visibleTasks(entries, mine ? userId : "", query).filter(
    ({ card }) =>
      scope === "all" || (card.status !== "done" && (scope === "active" || Boolean(card.due && card.due < today))),
  );
  const counts = new Map<string, number>();
  for (const { card } of tasks) counts.set(card.due, (counts.get(card.due) ?? 0) + 1);
  const [mapsOnly, setMapsOnly] = useState(false);
  const [materialSearch, findMaterial] = useState("");
  const [messageSearch, findMessage] = useState("");
  const materials = entries.filter((e) => e.card.kind === "material" && e.card.status !== "archived");
  const match = (e: Revision, q: string) =>
    [e.card.title, e.card.body, e.author].some((text) =>
      text.toLocaleLowerCase("ru").includes(q.trim().toLocaleLowerCase("ru")),
    );
  const filteredMaterials = materials.filter(
    (e) =>
      (!pendingOnly || e.card.status === "review") && (!mapsOnly || isMapLink(e.card.link)) && match(e, materialSearch),
  );
  const lookup = new Map(entries.map((e) => [e.id, e]));
  const author = (id?: string) =>
    members.find((m) => m.id === id)?.name ?? (id ? "Бывший участник" : "Без исполнителя");
  const respond = (e: Revision) => {
    reply(e);
    setTab("chat");
  };
  const openHistory = (e: Revision) => (
    <Button size="sm" onPress={() => show(e.id)}>
      <History size={14} aria-hidden />
      История
    </Button>
  );
  const buttons = (e: Revision) => (
    <div className={s.actions}>
      {edit && (
        <Button size="sm" onPress={() => setDraft({ kind: e.card.kind, entry: e })}>
          Изменить
        </Button>
      )}
      {edit && (
        <Button size="sm" onPress={() => respond(e)}>
          Обсудить
        </Button>
      )}
      {openHistory(e)}
    </div>
  );

  const task = (e: Revision) => {
    const c = e.card;
    return (
      <article key={e.id} className={s.card}>
        <div className={s.row}>
          <Badge tone={c.priority === "high" ? "warn" : "neutral"}>{c.priority && priorities[c.priority]}</Badge>
          {c.due && (
            <Badge tone={c.due < today && c.status !== "done" ? "crit" : "info"}>
              {c.due < today && c.status !== "done" ? "Просрочено · " : ""}
              {dueDate(c.due)}
            </Badge>
          )}
        </div>
        <strong>{c.title}</strong>
        {c.body && <p className={s.body}>{c.body}</p>}
        <p className={s.muted}>
          {author(c.assignee)} · {c.status && statuses[c.status]}
        </p>
        {edit && c.status !== "done" && (
          <Button
            size="sm"
            isDisabled={pending}
            onPress={() =>
              submit({
                op: "edit",
                id: e.id,
                version: e.version,
                card: { ...c, status: c.status === "todo" ? "doing" : "done" },
              })
            }
          >
            {c.status === "todo" ? "Начать работу" : "Завершить"}
          </Button>
        )}
        {buttons(e)}
      </article>
    );
  };
  const reset = () => {
    setLane("all");
    search("");
    setScope("all");
    filter(false);
  };
  const controls = (
    <div className={`${s.controls} ${s.filters}`}>
      <div className={s.selector}>
        <TextField label="Поиск задач" type="search" value={query} onChange={search} />
      </div>
      <div className={s.selector}>
        <Select
          label="Сроки"
          options={[
            { id: "all", label: "Все задачи" },
            { id: "active", label: "Открытые" },
            { id: "late", label: "Просроченные" },
          ]}
          value={scope}
          onChange={setScope}
        />
      </div>
      {tab === "tasks" && (
        <div className={s.selector}>
          <Select
            label="Колонки доски"
            options={[{ id: "all", label: "Все статусы" }, ...lanes.map((id) => ({ id, label: statuses[id] }))]}
            value={lane}
            onChange={setLane}
          />
        </div>
      )}
      <Checkbox isSelected={mine} onChange={filter}>
        Назначены мне
      </Checkbox>
      {(mine || lane !== "all" || scope !== "all" || query) && (
        <Button size="sm" onPress={reset}>
          Сбросить фильтры
        </Button>
      )}
      {edit && (
        <Button variant="primary" onPress={() => setDraft({ kind: "task" })}>
          <Plus size={16} aria-hidden />
          Добавить задачу
        </Button>
      )}
    </div>
  );
  const columns = (
    <div className={s.stack}>
      {controls}
      <div className={s.board}>
        {lanes
          .filter((l) => lane === "all" || l === lane)
          .map((l) => {
            const group = tasks.filter((e) => e.card.status === l);
            return (
              <div key={l} className={s.lane}>
                <div className={s.row}>
                  <strong>{statuses[l]}</strong>
                  <Badge tone={l === "doing" ? "info" : l === "done" ? "ok" : "neutral"}>{group.length}</Badge>
                </div>
                {page(group, l).map(task)}
                {load(group, l)}
                {!group.length && <p className={s.muted}>Нет задач</p>}
              </div>
            );
          })}
      </div>
    </div>
  );
  const date = new Date(`${month}-01T12:00:00Z`);
  const go = (step: number) => {
    const d = new Date(date);
    d.setUTCMonth(d.getUTCMonth() + step);
    changeMonth(d.toISOString().slice(0, 7));
    pick(d.toISOString().slice(0, 10));
  };
  const due = tasks.filter((e) => e.card.due === day);
  const calendar = (
    <div className={s.stack}>
      {controls}
      <div className={s.row}>
        <Button size="sm" aria-label="Предыдущий месяц" onPress={() => go(-1)}>
          <ChevronLeft size={16} aria-hidden />
        </Button>
        <strong>
          {date.toLocaleDateString("ru-RU", { month: "long", year: "numeric", timeZone: "Europe/Moscow" })}
        </strong>
        <Button size="sm" aria-label="Следующий месяц" onPress={() => go(1)}>
          <ChevronRight size={16} aria-hidden />
        </Button>
        <Button
          size="sm"
          onPress={() => {
            pick(today);
            changeMonth(today.slice(0, 7));
          }}
        >
          <CalendarDays size={15} aria-hidden />
          Сегодня
        </Button>
      </div>
      <div className={s.calendar}>
        {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((d) => (
          <span key={d}>{d}</span>
        ))}
        {monthGrid(month).map((iso) => {
          if (iso.startsWith("gap-")) return <span key={iso} />;
          const n = counts.get(iso) ?? 0;
          return (
            <button
              key={iso}
              type="button"
              aria-pressed={day === iso}
              aria-label={`${dueDate(iso)}, задач ${n}`}
              onClick={() => pick(iso)}
            >
              {Number(iso.slice(-2))}
              {n > 0 && <b>{n}</b>}
            </button>
          );
        })}
      </div>
      <strong>
        {dueDate(day)} · Задач {due.length}
      </strong>
      {page(due, "due").map(task)}
      {load(due, "due")}
      <p className={s.muted}>Задач без срока на доске · {tasks.filter((e) => !e.card.due).length}</p>
    </div>
  );
  const materialList = (
    <div className={s.stack}>
      <div className={s.controls}>
        <p className={s.content}>
          Владелец пространства согласует каждый материал. После правки решение нужно принять заново.
        </p>
        {edit && (
          <Button onPress={() => setDraft({ kind: "material" })}>
            <Plus size={16} aria-hidden />
            Передать на согласование
          </Button>
        )}
      </div>
      <div className={s.controls}>
        <div className={s.selector}>
          <TextField type="search" label="Поиск материалов" value={materialSearch} onChange={findMaterial} />
        </div>
        <Checkbox isSelected={mapsOnly} onChange={setMapsOnly}>
          Только карты
        </Checkbox>
        <Checkbox isSelected={pendingOnly} onChange={filterDecisions}>
          Ждут решения
        </Checkbox>
      </div>
      <ul className={s.list}>
        {page(filteredMaterials, "material").map((e) => {
          const c = e.card;
          const summary = viewSummary(c.link);
          const pub = publications.find((p) => p.id === c.publication);
          return (
            <li className={s.comment} key={e.id}>
              <div className={s.row}>
                <strong>{c.title}</strong>
                <Badge tone={c.status === "approved" ? "ok" : c.status === "rejected" ? "warn" : "info"}>
                  {c.status && statuses[c.status]}
                </Badge>
              </div>
              {summary && <p className={s.muted}>{summary}</p>}
              {c.body && <p className={s.body}>{c.body}</p>}
              <p className={s.muted}>
                {e.author} · {dateTime(e.time)} · Версия {e.version}
              </p>
              {e.reason && <p className={s.body}>{e.reason}</p>}
              <div className={s.actions}>
                {c.link ? (
                  <a
                    className="btn btn-sm"
                    href={localLink(c.link, window.location.origin)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {isMapLink(c.link) ? "Открыть карту" : "Открыть маршрут"}
                  </a>
                ) : pub ? (
                  pub.kind === "report" ? (
                    <a className="btn btn-sm" download href={`${base}${space.id}/reports/${pub.id}`}>
                      Скачать отчёт
                    </a>
                  ) : (
                    <Link className="btn btn-sm" to="/scenarios/$scenarioId" params={{ scenarioId: pub.resourceId }}>
                      К сценарию
                    </Link>
                  )
                ) : (
                  <span className={s.muted}>Нет доступа к публикации</span>
                )}
                {board.project.role === "owner" && c.status === "review" && (c.link || pub) && (
                  <Button size="sm" variant="primary" onPress={() => decide(e)}>
                    Принять решение
                  </Button>
                )}
              </div>
              {buttons(e)}
            </li>
          );
        })}
      </ul>
      {load(filteredMaterials, "material")}
      {materials.length > 0 && filteredMaterials.length === 0 && (
        <p role="status">Нет материалов по заданным условиям.</p>
      )}
      {!materials.length && (
        <p className={s.muted}>На согласование можно передать маршрут, карту, опубликованный сценарий или отчёт.</p>
      )}
    </div>
  );
  const messages = entries.filter((e) => e.card.kind === "message");
  const filteredMessages = messages.filter((e) => match(e, messageSearch));
  const chat = (
    <div className={s.stack}>
      {edit && (
        <Composer
          draft={messageDraft}
          onChange={setMessageDraft}
          answer={answer}
          cancel={() => reply(undefined)}
          members={members.filter((m) => m.id !== userId)}
          pending={pending}
          submit={submit}
        />
      )}
      {messages.length > 1 && (
        <div className={s.selector}>
          <TextField type="search" label="Поиск по тексту и автору" value={messageSearch} onChange={findMessage} />
        </div>
      )}
      <ul className={s.list}>
        {page(filteredMessages, "message").map((e) => {
          const parent = e.card.parent && lookup.get(e.card.parent);
          return (
            <li className={s.comment} key={e.id}>
              <div className={s.row}>
                <strong>{e.author}</strong>
                <span className={s.muted}>{dateTime(e.time)}</span>
              </div>
              {parent && (
                <blockquote className={s.quote}>
                  {parent.author} · {label(parent.card)}
                </blockquote>
              )}
              <p className={s.body}>
                {e.card.mention && <strong>@{author(e.card.mention)} </strong>}
                {e.card.body}
              </p>
              {edit && (
                <div>
                  <Button size="sm" isDisabled={pending} onPress={() => reply(e)}>
                    <Reply size={14} aria-hidden />
                    Ответить
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {load(filteredMessages, "message")}
      {messages.length > 0 && !filteredMessages.length && <p role="status">Нет сообщений по заданным условиям.</p>}
      {!messages.length && <p className={s.muted}>Сообщения проекта появятся здесь.</p>}
    </div>
  );
  const activity = (
    <div className={s.stack}>
      <p className={s.muted}>Последние 50 изменений. Все версии конкретной записи доступны в её истории.</p>
      <ul className={s.list}>
        {board.activity.map((a) => {
          const entry = lookup.get(a.id);
          return (
            <li className={s.item} key={a.id + a.version}>
              <div className={s.content}>
                <strong>{changeLabels[a.action]}</strong> · {entry && label(entry.card)}
                <p className={s.muted}>
                  {a.author} · {dateTime(a.time)} · Версия {a.version}
                </p>
              </div>
              {entry && openHistory(entry)}
            </li>
          );
        })}
      </ul>
    </div>
  );
  const archive = entries.filter((e) => e.card.status === "archived");
  const close = () => {
    setDraft(undefined);
    dismissResource();
  };
  const compact = useCompact();
  const tabs = [
    { id: "tasks", title: "Доска", content: columns },
    { id: "calendar", title: "Календарь", content: calendar },
    {
      id: "materials",
      title: `Согласование · ${materials.filter((m) => m.card.status === "review").length}`,
      content: materialList,
    },
    { id: "chat", title: `Обсуждение · ${messages.length}`, content: chat },
    { id: "activity", title: "Активность", content: activity },
    { id: "team", title: "Команда", content: team },
    ...(archive.length
      ? [
          {
            id: "archive",
            title: "Архив",
            content: (
              <ul className={s.list}>
                {page(archive, "archive").map((e) => (
                  <li className={s.item} key={e.id}>
                    <span className={s.content}>{e.card.title}</span>
                    {openHistory(e)}
                  </li>
                ))}
                {archive.length > 12 && <li>{load(archive, "archive")}</li>}
              </ul>
            ),
          },
        ]
      : []),
  ];
  const selected = tab === "archive" && !archive.length ? "tasks" : tab;
  return (
    <>
      {compact ? (
        <div className={s.stack}>
          <Select
            label="Раздел проекта"
            options={tabs.map(({ id, title }) => ({ id, label: title }))}
            value={selected}
            onChange={setTab}
          />
          {tabs.find((t) => t.id === selected)?.content}
        </div>
      ) : (
        <div className={s.tabs}>
          <Tabs label="Проект" selected={selected} onChange={setTab} items={tabs} />
        </div>
      )}
      {draft && edit && (
        <Edit
          {...props}
          clearFilters={reset}
          kind={draft.kind}
          initial={draft.entry}
          close={close}
          day={tab === "calendar" ? day : ""}
        />
      )}
      {history && (
        <Versions
          path={path}
          id={history}
          editable={edit}
          submit={submit}
          pending={pending}
          close={() => show(undefined)}
          members={members}
        />
      )}
      {decision && <Decision entry={decision} submit={submit} pending={pending} close={() => decide(undefined)} />}
    </>
  );
}

type Actions = { submit: Submit; pending: boolean; close: () => void };
function Decision({ entry, submit, pending, close }: Actions & { entry: Revision }) {
  const [value, note] = useState("");
  const send = (op: "approve" | "reject") => submit({ op, value, id: entry.id, version: entry.version }, close);
  return (
    <Modal
      title="Решение по материалу"
      description={entry.card.title}
      isOpen
      onOpenChange={close}
      actions={
        <>
          <Button isDisabled={pending || !value.trim()} onPress={() => send("reject")}>
            На доработку
          </Button>
          <Button variant="primary" isDisabled={pending} onPress={() => send("approve")}>
            Согласовать
          </Button>
        </>
      }
    >
      <TextArea
        label="Комментарий"
        value={value}
        onChange={note}
        maxLength={500}
        description="При возврате на доработку укажите причину."
      />
    </Modal>
  );
}

function Edit({
  clearFilters,
  kind,
  initial,
  close,
  day,
  board,
  publications,
  members,
  resource,
  submit,
  pending,
}: Props & { clearFilters: () => void; kind: Card["kind"]; initial?: Revision; close: () => void; day: string }) {
  const [card, set] = useState<Card>(() => initial?.card ?? { ...emptyCard(kind), due: day, link: resource ?? "" });
  const setField = (patch: Partial<Card>) => set({ ...card, ...patch });
  const material = kind === "material";
  const link = localLink(card.link, window.location.origin);
  const editors = members.filter(
    (m) => m.role !== "reader" && board.members.some((a) => a.id === m.id && a.access !== "reader"),
  );
  const stale = initial && initial.version !== board.cards.find((e) => e.id === initial.id)?.version;
  const valid =
    !stale &&
    card.title.trim() &&
    (!material || link || (card.publication && publications.some((p) => p.id === card.publication))) &&
    (!card.assignee || editors.some((m) => m.id === card.assignee));
  const save = () =>
    submit(
      { op: initial ? "edit" : "create", id: initial?.id, version: initial?.version, card: { ...card, link } },
      () => {
        if (!initial && !material) clearFilters();
        close();
      },
    );
  return (
    <Modal
      isOpen
      title={material ? "Материал проекта" : initial ? "Правка задачи" : "Новая задача"}
      onOpenChange={close}
      actions={
        <>
          {initial && (
            <Button
              isDisabled={pending}
              onPress={() => submit({ op: "archive", id: initial.id, version: initial.version }, close)}
            >
              В архив
            </Button>
          )}
          <Button onPress={close}>Отмена</Button>
          <Button variant="primary" isDisabled={!valid || pending} onPress={save}>
            {material ? "На согласование" : "Сохранить"}
          </Button>
        </>
      }
    >
      <div className={s.stack}>
        {stale && (
          <p role="alert" className="notice notice-error">
            Карточку изменили. Скопируйте свои правки и откройте её заново.
          </p>
        )}
        {material && (
          <>
            <Select
              label="Источник"
              value={card.publication ?? "link"}
              options={[
                { id: "link", label: "Ссылка на карту или маршрут" },
                ...publications.map((p) => ({
                  id: p.id,
                  label: (p.kind === "report" ? "Отчёт · " : "Сценарий · ") + p.title,
                })),
              ]}
              onChange={(id) =>
                setField({
                  link: "",
                  publication: id === "link" ? undefined : id,
                  title: publications.find((p) => p.id === id)?.title.slice(0, 140) ?? card.title,
                })
              }
            />
            {card.publication ? (
              <p className={s.muted}>Доступ к оригиналу определяется правами на публикацию в пространстве.</p>
            ) : (
              <TextField
                label="Ссылка FreightFlow"
                maxLength={9000}
                value={card.link}
                onChange={(link) => setField({ link })}
                description="Скопируйте ссылку с карты, из картографии или маршрута. Участники проекта увидят её параметры."
                errorMessage={card.link && !link ? "Укажите ссылку на карту или рейс на этом сайте." : undefined}
              />
            )}
            {isMapLink(link) && <p className={s.muted}>{viewSummary(link)}</p>}
          </>
        )}
        <TextField
          label="Название"
          value={card.title}
          onChange={(title) => setField({ title })}
          isRequired
          maxLength={140}
        />
        <TextArea
          label="Описание"
          value={card.body}
          onChange={(body) => setField({ body })}
          rows={3}
          maxLength={2000}
        />
        {!material && (
          <>
            <Select
              label="Исполнитель"
              options={[{ id: blank, label: "Без исполнителя" }, ...memberOptions(editors)]}
              value={card.assignee ?? blank}
              onChange={(id) => setField({ assignee: id === blank ? undefined : id })}
            />
            <label className="field">
              <span className="label">Срок</span>
              <input
                type="date"
                className="input"
                value={card.due}
                max="9999-12-31"
                onChange={(e) => setField({ due: e.target.value })}
              />
            </label>
            <Select
              label="Приоритет"
              options={Object.entries(priorities).map(([id, label]) => ({ id, label }))}
              value={card.priority}
              onChange={(id) => setField({ priority: id as Card["priority"] })}
            />
            <Select
              label="Статус"
              options={lanes.map((id) => ({ id, label: statuses[id] }))}
              value={card.status}
              onChange={(id) => setField({ status: id as Card["status"] })}
            />
          </>
        )}
      </div>
    </Modal>
  );
}

function Versions({
  id,
  path,
  editable,
  submit,
  pending,
  close,
  members,
}: Actions & { id: string; path: string; editable: boolean; members: Member[] }) {
  const history = useQuery({
    queryKey: ["workspaces", path, id],
    queryFn: ({ signal }) => request<Board>(`${path}?card=${id}`, signal),
    ...freshness,
  });
  const head = history.data?.cards[0];
  return (
    <Modal
      title="История версий"
      isOpen
      onOpenChange={close}
      description="Сверьте изменения с текущей версией. Восстановление создаёт новую запись, материал снова поступает на согласование."
    >
      {history.isError ? (
        <p role="alert">{problemMessage(history.error)}</p>
      ) : !head ? (
        <Skeleton height={150} />
      ) : (
        <ul className={s.list}>
          {history.data?.cards.map((e) => {
            const c = e.card;
            return (
              <li key={e.version} className={s.comment}>
                <strong>
                  {changeLabels[e.action]} · Версия {e.version}
                  {e.version === head.version ? " · Текущая" : ""}
                </strong>
                <p className={s.muted}>
                  {e.author} · {dateTime(e.time)}
                </p>
                <p>{c.title}</p>
                <p className={s.body}>{c.body}</p>
                <p className={s.muted}>
                  {subtitle(c)}
                  {c.assignee && ` · ${members.find((m) => m.id === c.assignee)?.name ?? "Бывший участник"}`}
                </p>
                {c.link && (
                  <a href={localLink(c.link, window.location.origin)} target="_blank" rel="noopener noreferrer">
                    Открыть версию по ссылке
                  </a>
                )}
                {e.reason && <p className={s.body}>{e.reason}</p>}
                {editable && e.version !== head.version && c.status !== "archived" && (
                  <Button
                    size="sm"
                    isDisabled={pending}
                    onPress={() => submit({ op: "restore", id, version: head.version, restore: e.version }, close)}
                  >
                    Восстановить версию {e.version}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

function Composer({
  draft,
  onChange,
  answer,
  cancel,
  submit,
  members,
  pending,
}: {
  draft: typeof emptyMessage;
  onChange: (draft: typeof emptyMessage) => void;
  answer?: Revision;
  cancel: () => void;
  submit: Submit;
  members: Member[];
  pending: boolean;
}) {
  const { body, mention } = draft;
  const form = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!answer?.id) return;
    const field = form.current?.querySelector("textarea");
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "nearest" });
  }, [answer?.id]);
  const send = () =>
    submit(
      {
        op: "create",
        card: { ...emptyCard("message"), body, mention: mention === blank ? undefined : mention, parent: answer?.id },
      },
      () => {
        onChange(emptyMessage);
        cancel();
      },
    );
  return (
    <div ref={form} className={s.stack}>
      {answer && (
        <div className={s.row}>
          <blockquote className={s.quote}>Ответ · {label(answer.card)}</blockquote>
          <Button size="sm" isDisabled={pending} onPress={cancel}>
            Отменить ответ
          </Button>
        </div>
      )}
      <TextArea
        rows={3}
        label="Сообщение команде"
        value={body}
        onChange={(body) => onChange({ ...draft, body })}
        isReadOnly={pending}
        maxLength={2000}
      />
      <div className={s.controls}>
        {members.length > 0 && (
          <div className={s.selector}>
            <Select
              label="Упомянуть участника"
              value={mention}
              options={[
                { id: blank, label: "Без упоминания" },
                ...members.map((m) => ({ id: m.id, label: `@${m.name}` })),
              ]}
              isDisabled={pending}
              onChange={(mention) => onChange({ ...draft, mention })}
            />
          </div>
        )}
        <Button variant="primary" isDisabled={!body.trim() || pending} onPress={send}>
          <Send size={15} aria-hidden />
          Отправить
        </Button>
      </div>
    </div>
  );
}
