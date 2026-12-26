import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CalendarDays, Plus, RefreshCw, Truck, Users } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Guard } from "@/app/Guard";
import { $api, problemMessage } from "@/shared/api/client";
import { useMe } from "@/shared/auth";
import { Badge, Button, EmptyState, Modal, PageHeader, Section, Select, Skeleton } from "@/shared/ui";
import { CopyValue } from "@/shared/ui/CopyValue";
import { Tabs } from "@/shared/ui/navigation";
import { toast } from "@/shared/ui/toast";
import { spaceOptions, useSpaces } from "../workspaces/api";
import { Brief, type Destination } from "./Brief";
import { DispatchMap } from "./DispatchMap";
import { dispatch, displayDate, type Edit, today } from "./dispatch";
import { Editor, type FormKind } from "./Editor";
import s from "./fleet.module.css";
import { Orders, Runs, Vehicles } from "./Lists";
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
  const qc = useQueryClient();
  const [chosen, setChosen] = useState<string>();
  const [date, setDate] = useState(today);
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
        <div className={s.stack}>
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
            <Shift key={space + date} space={space} day={date} select={setDate} />
          ) : (
            <p role="status">Выберите пространство и дату смены.</p>
          )}
        </div>
      )}
    </>
  );
}

function Shift({ space, day, select }: { space: string; day: string; select: (d: string) => void }) {
  const qc = useQueryClient();
  const key = ["fleet", space, day];
  const [form, setForm] = useState<FormKind>();
  const [confirm, setConfirm] = useState<{ title: string; edit: Edit }>();
  const [tab, setTab] = useState("orders");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [review, setReview] = useState<string>();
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
    refetchInterval: form || confirm || review ? false : 30000,
    refetchOnWindowFocus: !form && !confirm && !review,
  });
  const profiles = $api.useQuery("get", "/routing/profiles");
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
      if (edit.action === "plan" || edit.action === "start") show("trips");
      if (edit.action === "order" || edit.action === "shift") show("orders");
      if (edit.action === "vehicle") show("vehicles");
      toast.success(edit.action === "plan" ? "Рейсы сформированы" : "Изменения сохранены");
    },
    onError: (err) => {
      toast.error(problemMessage(err));
      void result.refetch();
    },
  });
  if (result.isPending) return <Skeleton height={240} />;
  if (!board || !summary || result.isError)
    return (
      <div role="alert" className="notice notice-error">
        {problemMessage(result.error)}
        <Button onPress={() => void result.refetch()}>Повторить</Button>
      </div>
    );
  const editable = board.editable;
  const pending = submit.isPending;
  const active = day >= today();
  const free = summary.orders.free.length;
  const started = board.trips.some((t) => t.started);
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
            <Button size="sm" isDisabled={pending || result.isFetching} onPress={() => void result.refetch()}>
              <RefreshCw size={14} />
              Обновить
            </Button>
          </>
        }
      >
        <div className={s.stack}>
          <Brief summary={summary} day={day} asOf={asOf} go={go} fleet={board.vehicles.length} />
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
                {active && free > 0 && (
                  <Button
                    variant="primary"
                    isDisabled={pending || !board.vehicles.some((v) => !v.offline)}
                    onPress={() => submit.mutate({ action: "plan" })}
                  >
                    Распределить · {free}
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
              Сначала заказы с ранним сроком, при равном сроке — более тяжёлые. Система ищет ближайшую по прямой
              последнюю остановку или склад с учётом свободного места и массы. Назначенные заказы остаются в рейсе. На
              машину приходится один рейс за смену, до 24 остановок. Перед выездом проверьте маршрут, пропуска и сроки
              по дорожной сети. Время выезда и доставки фиксируется при подтверждении диспетчером. Список обновляется
              каждые 30 секунд.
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
              Для распределения заказов используйте action «plan», для подтверждения выезда — «start» и vehicleId, для
              доставки — «deliver», vehicleId и id заказа. Каждая команда требует актуальную revision и возвращает
              состояние смены.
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
              ...(board.depot ? [{ id: "map", title: "Карта", content: <DispatchMap board={board} /> }] : []),
            ]}
          />
        </div>
      </Section>
      {review && (
        <Review
          key={board.revision}
          {...config}
          vehicleId={review}
          close={() => setReview(undefined)}
          start={() => submit.mutate({ action: "start", vehicleId: review })}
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
