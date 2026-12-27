import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CalendarDays, Plus, RefreshCw, Truck, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Guard } from "@/app/Guard";
import { $api, problemMessage } from "@/shared/api/client";
import { can, useMe } from "@/shared/auth";
import { Badge, Button, EmptyState, Modal, PageHeader, Section, Select, Skeleton } from "@/shared/ui";
import { CopyValue } from "@/shared/ui/CopyValue";
import { Tabs } from "@/shared/ui/navigation";
import { toast } from "@/shared/ui/toast";
import { spaceOptions, useSpaces } from "../workspaces/api";
import { Brief, type Destination } from "./Brief";
import { DispatchCenter } from "./DispatchCenter";
import { DispatchMap } from "./DispatchMap";
import { DriverDesk } from "./DriverDesk";
import { dispatch, displayDate, type Edit, today, tripId } from "./dispatch";
import { useQueuedShifts } from "./driverQueue";
import { Editor, type FormKind } from "./Editor";
import s from "./fleet.module.css";
import { Orders, Runs, Vehicles } from "./Lists";
import { Planner } from "./Planner";
import { Review } from "./Review";
import { shiftSummary } from "./shift";

export default function FleetPage() {
  return (
    <Guard permission="fleet.manage">
      <Fleet />
    </Guard>
  );
}

function Fleet() {
  const spaces = useSpaces();
  const userId = useMe().data?.id;
  const queue = useQueuedShifts(userId);
  const [delivery, setDelivery] = useState<{ space: string; day: string }>();
  const qc = useQueryClient();
  const [chosen, setChosen] = useState<string | undefined>(
    () => new URLSearchParams(location.search).get("space") || undefined,
  );
  const [date, setDate] = useState(() => {
    const d = new URLSearchParams(location.search).get("day");
    return d && /^20\d\d-\d\d-\d\d$/.test(d) ? d : today();
  });
  const all = spaces.data ?? [];
  const last = qc.getQueryData<string>(["lastWorkspace", userId]);
  const space = chosen ?? all.find((w) => w.id === last)?.id ?? (all.length === 1 ? all[0]?.id : undefined);
  return (
    <>
      <PageHeader
        title="Автопарк"
        subtitle="Заказы и диспетчеризация"
        illustration="fleet"
        actions={
          <Link className="btn btn-sm" to="/workspaces">
            <Users size={15} />
            Моя команда
          </Link>
        }
      />
      {queue.length > 0 && (
        <Section title="Отметки водителя на устройстве" description="Откройте смену для отправки или проверки отметок.">
          <div className={s.stack}>
            {queue.map((q) => {
              const team = all.find((w) => w.id === q.space);
              return (
                <div className={s.item} key={q.space + q.day}>
                  <strong className={s.grow}>
                    {displayDate(q.day)} · {team?.name ?? "Смена"} · В очереди {q.count}
                  </strong>
                  {team ? (
                    <Button
                      onPress={() => {
                        setChosen(q.space);
                        setDate(q.day);
                        setDelivery({ space: q.space, day: q.day });
                      }}
                    >
                      Открыть смену
                    </Button>
                  ) : (
                    !spaces.isPending && <DriverDesk board={undefined} space={q.space} day={q.day} />
                  )}
                </div>
              );
            })}
          </div>
        </Section>
      )}
      {spaces.isPending ? (
        <Skeleton height={180} />
      ) : spaces.isError ? (
        <p role="alert" className="notice notice-error">
          {problemMessage(spaces.error)}
        </p>
      ) : !all.length ? (
        <Section>
          <EmptyState
            title="Создайте рабочее пространство"
            icon={<Truck size={24} />}
            action={
              <Link className="btn btn-primary" to="/workspaces">
                Перейти к пространствам
              </Link>
            }
          >
            Автомобили, заказы и рейсы хранятся отдельно для каждой команды. Можно работать одному или пригласить
            диспетчеров.
          </EmptyState>
        </Section>
      ) : (
        <>
          <Section>
            <div className={s.controls}>
              <div className={s.grow}>
                <Select
                  label="Организация и пространство"
                  options={spaceOptions(all)}
                  value={space ?? null}
                  onChange={setChosen}
                />
              </div>
              <label className="field">
                <span className="label">Дата смены, МСК</span>
                <input
                  type="date"
                  min="2000-01-01"
                  max="2100-12-31"
                  className="input"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <Button onPress={() => setDate(today())}>
                <CalendarDays size={16} />
                Сегодня
              </Button>
            </div>
          </Section>
          {space && date && all.some((w) => w.id === space) ? (
            <Shift
              key={space + date}
              space={space}
              day={date}
              select={setDate}
              delivery={delivery?.space === space && delivery.day === date ? delivery : undefined}
              queued={queue.some((q) => q.space === space && q.day === date)}
            />
          ) : (
            <p className={s.note} role="status">
              Выберите пространство и дату смены.
            </p>
          )}
        </>
      )}
    </>
  );
}

function Shift({
  space,
  day,
  select,
  delivery,
  queued,
}: {
  space: string;
  day: string;
  select: (d: string) => void;
  delivery?: { space: string; day: string };
  queued: boolean;
}) {
  const qc = useQueryClient();
  const key = ["fleet", space, day];
  const [form, setForm] = useState<FormKind>();
  const [confirm, setConfirm] = useState<{ title: string; edit: Edit }>();
  const [tab, setTab] = useState(delivery ? "driver" : "orders");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [review, setReview] = useState<string>();
  const [planning, setPlanning] = useState(false);
  const canRoute = can(useMe().data, "routing.use");
  const list = useRef<HTMLDivElement>(null);
  const show = (next: string) => {
    setTab(next);
    setQuery("");
    setFilter("all");
  };
  const go = (...[next, status]: Destination) => {
    setTab(next);
    setQuery("");
    setFilter(status);
    requestAnimationFrame(() => {
      list.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
      list.current?.scrollIntoView({ block: "start" });
    });
  };
  const result = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => dispatch(space, day, signal),
    retry: false,
    gcTime: 0,
    refetchInterval: form || confirm || review || planning ? false : 30000,
    refetchOnWindowFocus: !form && !confirm && !review && !planning,
  });
  const profiles = $api.useQuery("get", "/routing/profiles");
  const ready = !!result.data;
  useEffect(() => {
    if (!delivery || !ready) return;
    setTab("driver");
    const frame = requestAnimationFrame(() => list.current?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [delivery, ready]);
  const board = result.data;
  const asOf = new Date(result.dataUpdatedAt).toISOString();
  const summary = useMemo(() => board && shiftSummary(board, day, asOf), [board, day, asOf]);
  const submit = useMutation({
    mutationFn: (edit: Edit) => dispatch(space, day, undefined, { ...edit, revision: board?.revision ?? -1 }),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: key });
    },
    onSuccess: (next, edit) => {
      qc.setQueryData(key, next);
      setForm(undefined);
      setConfirm(undefined);
      setReview(undefined);
      setPlanning(false);
      if (edit.action === "plan" || edit.action === "start" || edit.action === "roadPlan") show("trips");
      if (edit.action === "order" || edit.action === "shift") show("orders");
      if (edit.action === "vehicle") show("vehicles");
      toast.success(
        edit.action === "plan" || edit.action === "roadPlan" ? "Рейсы сформированы" : "Изменения сохранены",
      );
    },
    onError: (err) => {
      toast.error(problemMessage(err));
      void result.refetch();
    },
  });
  if (result.isPending) return <Skeleton height={240} />;
  if (!board || !summary || (result.isError && !(result.error instanceof TypeError)))
    return (
      <div role="alert" className="notice notice-error">
        {problemMessage(result.error)}
        <Button onPress={() => void result.refetch()}>Повторить</Button>
        {queued && <DriverDesk board={undefined} space={space} day={day} />}
      </div>
    );
  const editable = board.editable;
  const pending = submit.isPending;
  const active = day >= today();
  const free = summary.orders.free.length;
  const started = board.trips.some((t) => t.started);
  const reviewed = board.trips.find((t) => tripId(t) === review);
  const config = {
    board,
    day,
    pending,
    profiles: profiles.data ?? [],
    save: (edit: Edit) => submit.mutate(edit),
    ask: (title: string, edit: Edit) => {
      submit.reset();
      setConfirm({ title, edit });
    },
  };
  const open = (kind: FormKind) => {
    submit.reset();
    setForm(kind);
  };
  const close = () => {
    setConfirm(undefined);
    setForm(undefined);
  };

  return (
    <>
      {result.isError && (
        <p role="status" className="notice notice-info">
          Нет связи. Показана последняя загруженная смена. Отметки водителя можно сохранить на устройстве.
        </p>
      )}
      <Section
        title={board.depot?.label ?? "Смена не настроена"}
        description={
          board.depot
            ? `Выезд со склада в ${board.departure} МСК · ${displayDate(day)}`
            : "Добавьте машины и укажите склад, затем примите заказы на выбранную дату."
        }
        actions={
          <>
            {editable && active && !started && (
              <Button size="sm" isDisabled={pending} onPress={() => open("shift")}>
                {board.depot ? "Изменить смену" : "Указать склад"}
              </Button>
            )}
            {editable && board.trips.length > 0 && !pending && !result.isError && (
              <Link
                className="btn btn-sm"
                to="/workspaces"
                search={{ space, shift: day, fleetRevision: board.revision }}
              >
                Передать на согласование
              </Link>
            )}
            <Button size="sm" isDisabled={pending || result.isFetching} onPress={() => void result.refetch()}>
              <RefreshCw size={14} />
              Обновить
            </Button>
          </>
        }
      >
        <div className={s.stack}>
          <Brief summary={summary} day={day} asOf={asOf} go={go} fleet={board.vehicles.length} />
          {board.depots?.length ? (
            <div className={s.row}>
              <span className={s.hint}>Дополнительные склады</span>
              {board.depots.map((d) => (
                <Badge key={d.id}>{d.label}</Badge>
              ))}
            </div>
          ) : null}
          <div className={s.controls}>
            {board.dates.length > 0 && (
              <div className={s.grow}>
                <Select
                  label="История смен"
                  value={board.dates.includes(day) ? day : null}
                  options={board.dates.map((d) => ({ id: d, label: displayDate(d) }))}
                  onChange={select}
                />
              </div>
            )}
            {editable ? (
              <div className={s.row}>
                <Button isDisabled={pending || !profiles.data?.length} onPress={() => open("vehicle")}>
                  <Plus size={16} />
                  Машина
                </Button>
                {active && board.depot && (
                  <Button isDisabled={pending} onPress={() => open("order")}>
                    <Plus size={16} />
                    Заказ
                  </Button>
                )}
                {active && board.depot && (board.depots?.length ?? 0) < 9 && (
                  <Button isDisabled={pending} onPress={() => open("depot")}>
                    <Plus size={16} />
                    Склад
                  </Button>
                )}
                {active && board.depot && summary.orders.active.length > 0 && canRoute && (
                  <Button
                    variant="primary"
                    isDisabled={pending || !board.vehicles.some((v) => !v.offline)}
                    onPress={() => {
                      submit.reset();
                      setPlanning(true);
                    }}
                  >
                    Рассчитать по дорогам
                  </Button>
                )}
                {active &&
                  free > 0 &&
                  !summary.orders.free.some((o) => o.depotId || o.from || o.serviceMin || o.pinned) && (
                    <Button
                      isDisabled={pending || !board.vehicles.some((v) => !v.offline)}
                      onPress={() => submit.mutate({ action: "plan" })}
                    >
                      По прямой · {free}
                    </Button>
                  )}
              </div>
            ) : (
              <Badge>Только просмотр</Badge>
            )}
          </div>
          {profiles.isError && (
            <p role="alert" className="notice notice-error">
              Не удалось загрузить профили машин. <Button onPress={() => void profiles.refetch()}>Повторить</Button>
            </p>
          )}
          <details>
            <summary className="disclosure learn">
              Как распределяются заказы?
              <span className="disclosure-state" aria-hidden="true" />
            </summary>
            <p className={s.note}>
              Расчёт по дорогам учитывает профиль и пропуска каждой машины, груз, окно доставки, разгрузку и возврат на
              склад. Сначала распределяются заказы с закреплённой машиной, затем остальные по сроку и массе. Вставка с
              наименьшими дополнительными затратами проверяется для каждой машины и рейса. Вариант «По прямой» добавляет
              свободные заказы к ближайшей остановке с учётом массы и объёма. Для него доступен один рейс на машину с
              основного склада без окон и разгрузки. В каждом рейсе до 24 остановок. Список обновляется каждые 30
              секунд.
            </p>
          </details>
          <details>
            <summary className="disclosure learn">
              Подключить систему учёта через API
              <span className="disclosure-state" aria-hidden="true" />
            </summary>
            <p className={s.note}>
              В профиле выпустите токен с правом «Автопарк и диспетчеризация». Укажите его в заголовке Authorization как
              Bearer. Токен действует в пределах прав его владельца в команде.
            </p>
            <div className={s.row}>
              <code className={s.grow}>
                /api/v1/fleet/{space}/{day}
              </code>
              <CopyValue
                value={`${window.location.origin}/api/v1/fleet/${space}/${day}`}
                label="Скопировать адрес API смены"
              />
            </div>
            <p className={s.note}>
              GET возвращает машины, заказы, рейсы и общую версию revision. Для добавления заказа отправьте POST с
              Content-Type application/json на тот же адрес. Укажите номер в name, массу в кг, объём в литрах и срок по
              Москве. Координаты в WGS 84. При ответе 409 заново запросите смену и проверьте список заказов.
            </p>
            <p className={s.note}>
              Для пакетной загрузки передайте <code>action: importOrders</code>, текущую редакцию и массив{" "}
              <code>orders</code> из 1–100 заказов. В каждом заказе укажите поля из примера, кроме revision и action.
              При ошибке весь пакет отклоняется. Уведомления <code>fleet.changed</code> владелец включает в{" "}
              <Link to="/profile" hash="webhooks">
                профиле
              </Link>
              . <Link to="/api-docs">Описание полей API</Link>.
            </p>
            <p className={s.note}>
              <code>
                {JSON.stringify({
                  revision: board.revision,
                  action: "order",
                  name: "Номер заказа",
                  kg: 100,
                  liters: 250,
                  clock: "18:00",
                  point: { label: "Адрес доставки", lon: 37.62, lat: 55.75 },
                })}
              </code>
            </p>
            <p className={s.note}>
              Для расчёта по дорогам передайте previewRoadPlan и planning. Для подтверждения передайте roadPlan, те же
              параметры и полученный preview. Для выезда укажите «start», vehicleId и tripId, для доставки — «deliver»,
              vehicleId, tripId и id заказа. Каждая команда требует актуальную revision и возвращает состояние смены.
            </p>
          </details>
        </div>
      </Section>
      <Section>
        <div ref={list} className={s.list}>
          <Tabs
            label="Диспетчеризация"
            selected={tab}
            onChange={show}
            items={[
              {
                id: "orders",
                title: `Заказы · ${board.orders.length}`,
                content: (
                  <Orders
                    {...config}
                    query={query}
                    setQuery={setQuery}
                    summary={summary}
                    filter={filter}
                    setFilter={setFilter}
                  />
                ),
              },
              {
                id: "trips",
                title: `Рейсы · ${board.trips.length}`,
                content: (
                  <Runs {...config} summary={summary} filter={filter} setFilter={setFilter} review={setReview} />
                ),
              },
              { id: "vehicles", title: "Машины", content: <Vehicles {...config} /> },
              ...(board.depot
                ? [
                    {
                      id: "dispatch",
                      title: "Диспетчерский центр",
                      content: <DispatchCenter {...config} space={space} />,
                    },
                  ]
                : []),
              { id: "driver", title: "Водитель", content: <DriverDesk board={board} day={day} space={space} /> },
              ...(board.depot ? [{ id: "map", title: "Карта", content: <DispatchMap board={board} /> }] : []),
            ]}
          />
        </div>
      </Section>
      {planning && (
        <Planner
          {...config}
          space={space}
          close={() => setPlanning(false)}
          error={submit.isError ? problemMessage(submit.error) : undefined}
        />
      )}
      {review && (
        <Review
          key={board.revision}
          {...config}
          id={review}
          close={() => setReview(undefined)}
          start={() => reviewed && submit.mutate({ action: "start", vehicleId: reviewed.vehicleId, tripId: review })}
        />
      )}
      {form && (
        <Editor
          kind={form}
          {...config}
          close={close}
          error={submit.isError ? problemMessage(submit.error) : undefined}
        />
      )}
      {confirm && (
        <Modal
          isOpen
          title={confirm.title}
          description="После подтверждения запись сохранится в истории смены."
          onOpenChange={(v) => {
            if (!v && !pending) close();
          }}
          actions={
            <>
              <Button isDisabled={pending} onPress={close}>
                Назад
              </Button>
              <Button variant="primary" isDisabled={pending} onPress={() => submit.mutate(confirm.edit)}>
                Подтвердить
              </Button>
            </>
          }
        />
      )}
    </>
  );
}
