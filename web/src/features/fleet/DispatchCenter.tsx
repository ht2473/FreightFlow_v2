import { Route, Truck } from "lucide-react";
import { useMemo, useState } from "react";
import { $api, problemMessage } from "@/shared/api/client";
import { can, useMe } from "@/shared/auth";
import { num } from "@/shared/format";
import { Badge, Button, EmptyState, Select, TextField } from "@/shared/ui";
import { asVehicle } from "../network/journey";
import { DispatchMap } from "./DispatchMap";
import { alertsFor, alternatives, departurePoint, type Work } from "./DispatchRoutes";
import {
  type Board,
  clock,
  deviation,
  type Edit,
  type Order,
  type Profile,
  type Trip,
  tripDepot,
  tripId,
  tripPlan,
  type Vehicle,
  vehiclePasses,
} from "./dispatch";
import { driverOrders, eventFor, eventTitle } from "./driverQueue";
import s from "./fleet.module.css";

type Props = {
  space: string;
  board: Board;
  day: string;
  pending: boolean;
  profiles: Profile[];
  ask: (title: string, edit: Edit) => void;
};

export function DispatchCenter(props: Props) {
  const { board, day } = props;
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const now = new Date().toISOString();
  const runs = board.trips
    .map((t, i) => {
      const orders = driverOrders(board, t);
      const vehicle = board.vehicles.find((v) => v.id === t.vehicleId);
      const driver = (board.drivers ?? board.members).find((m) => m.id === t.driverId);
      const alerts = alertsFor(t, orders, day, t.schedule?.departure ?? board.departure, now);
      if (!driver && t.driverId && !t.finished) alerts.push("Водитель недоступен");
      return { t, orders, vehicle, driver, alerts, index: i + 1 };
    })
    .sort((a, b) => b.alerts.length - a.alerts.length);
  const counts = [
    { id: "all", label: "Всего рейсов", count: runs.length },
    { id: "risk", label: "Требуют внимания", count: runs.filter((r) => r.alerts.length).length },
    { id: "road", label: "В пути", count: runs.filter((r) => r.t.started && !r.t.finished).length },
    { id: "done", label: "Завершены", count: runs.filter((r) => r.t.finished).length },
  ];
  const matches = runs.filter(({ t, alerts, vehicle, driver, orders }) => {
    if (
      (filter === "risk" && !alerts.length) ||
      (filter === "road" && (!t.started || t.finished)) ||
      (filter === "done" && !t.finished)
    )
      return false;
    return [vehicle?.name, driver?.name, ...orders.map((o) => o.number)].some((x) =>
      x?.toLowerCase().includes(query.trim().toLowerCase()),
    );
  });
  const active = matches.find((r) => tripId(r.t) === selected) ?? matches[0];
  if (!runs.length)
    return (
      <EmptyState title="Рейсы ещё не сформированы" icon={<Truck size={24} />}>
        Добавьте заказы и распределите их по машинам. Здесь появятся назначения и отклонения от плана.
      </EmptyState>
    );
  return (
    <div className={s.stack}>
      <div className={s.grid}>
        {counts.map((c) => (
          <button
            type="button"
            className={s.stat}
            key={c.id}
            aria-pressed={filter === c.id}
            data-warning={c.id === "risk" && !!c.count}
            onClick={() => setFilter(c.id)}
          >
            {c.label}
            <strong>{c.count}</strong>
          </button>
        ))}
      </div>
      <div className={s.controls}>
        <div className={s.grow}>
          <TextField label="Машина, водитель или номер заказа" searchIcon value={query} onChange={setQuery} />
        </div>
        {active && (
          <div className={s.grow}>
            <Select
              label="Рейс · сначала с отклонениями"
              value={tripId(active.t)}
              onChange={setSelected}
              options={matches.map(({ t, index, alerts, vehicle }) => ({
                id: tripId(t),
                label: `№ ${index} · ${vehicle?.name} · ${t.schedule?.departure ?? board.departure}${alerts.length ? ` · замечаний ${alerts.length}` : ""}`,
              }))}
            />
          </div>
        )}
      </div>
      {active ? (
        <Run
          {...props}
          key={`${tripId(active.t)}:${active.t.assignment ?? ""}`}
          trip={active.t}
          orders={active.orders}
          vehicle={active.vehicle}
          alerts={active.alerts}
        />
      ) : (
        <p role="status">Подходящих рейсов нет. Измените фильтр или запрос.</p>
      )}
    </div>
  );
}

function Run({
  board,
  day,
  pending,
  profiles,
  ask,
  trip,
  orders,
  vehicle,
  alerts,
}: Props & { trip: Trip; orders: Order[]; vehicle?: Vehicle; alerts: string[] }) {
  const [driver, setDriver] = useState<string>();
  const drivers = board.drivers ?? board.members;
  const selected = driver ?? (drivers.some((m) => m.id === trip.driverId) ? trip.driverId : "none");
  const driverName = drivers.find((m) => m.id === selected)?.name;
  const driverId = selected === "none" ? "" : selected;
  const canRoute = can(useMe().data, "routing.use");
  const profile = profiles.find((p) => p.code === vehicle?.profile);
  const next = orders.find((o) => !o.delivered);
  const servicing = orders.some(
    (o) => !o.delivered && ["arrived", "unloading"].includes(eventFor(trip, o.id)?.kind ?? ""),
  );
  return (
    <article className={s.trip}>
      <div className={s.row}>
        <strong>
          {vehicle?.name} · {tripDepot(board, trip)?.label}
        </strong>
        <Badge tone={trip.finished ? "ok" : "info"}>
          {trip.finished ? "Завершён" : trip.started ? "В пути" : "Запланирован"}
        </Badge>
        <span>
          Доставлено {orders.filter((o) => o.delivered).length} из {orders.length}
        </span>
      </div>
      {alerts.length > 0 && (
        <p className="notice notice-info" role="status">
          {alerts.join(" · ")}
        </p>
      )}
      <p>
        Выезд по плану в {trip.schedule?.departure ?? board.departure} МСК
        {trip.started && ` · фактически в ${clock(trip.started, day)}`}
        {trip.finished && ` · завершён в ${clock(trip.finished, day)}`}
      </p>
      {board.editable && !trip.finished ? (
        <>
          <div className={s.controls}>
            <div className={s.grow}>
              <Select
                label="Водитель рейса"
                value={selected ?? null}
                onChange={setDriver}
                options={[{ id: "none", label: "Без водителя" }, ...drivers.map((m) => ({ id: m.id, label: m.name }))]}
              />
            </div>
            <Button
              isDisabled={pending || driverId === (trip.driverId ?? "") || (!!driverId && !driverName)}
              onPress={() =>
                ask(driverName ? `Назначить водителем · ${driverName}?` : "Снять водителя с рейса?", {
                  action: "assignDriver",
                  tripId: tripId(trip),
                  vehicleId: trip.vehicleId,
                  driverId,
                })
              }
            >
              {driverId ? "Назначить" : "Снять назначение"}
            </Button>
          </div>
          <p className={s.hint}>
            Для доступа только к своим рейсам нужна роль «Водитель». Добавьте водителя в пространство как читателя. Он
            увидит задания в разделе «Мои рейсы». Диспетчер может вести рейс на вкладке «Водитель».
          </p>
        </>
      ) : (
        <span>Водитель · {drivers.find((m) => m.id === trip.driverId)?.name ?? "Нет назначения"}</span>
      )}
      {trip.position && (
        <p>
          Точка водителя от {clock(trip.position.at, day)} МСК · ±{Math.ceil(trip.position.accuracy)} м · вкладка
          «Карта»
        </p>
      )}
      <div className={s.stack}>
        {orders.map((o) => {
          const current = eventFor(trip, o.id);
          const plan = trip.schedule?.stops.find((stop) => stop.id === o.id);
          const arrival = trip.events?.findLast((e) => e.orderId === o.id && e.kind === "arrived")?.at;
          const delta = arrival && plan ? deviation(arrival, day, plan.arrival) : undefined;
          return (
            <div className={s.item} key={o.id}>
              <div className={s.grow}>
                <strong>
                  {o.number} · {o.point.label}
                </strong>
                <span className={s.hint}>
                  До {o.due}
                  {plan && ` · по плану ${plan.arrival}`}
                  {arrival && ` · прибытие ${clock(arrival, day)}`}
                  {delta !== undefined && ` (${delta > 0 ? "+" : ""}${delta} мин)`}
                </span>
              </div>
              <Badge tone={o.delivered ? "ok" : current?.kind === "issue" ? "crit" : "neutral"}>
                {o.delivered
                  ? `Доставлено · ${clock(o.delivered, day)}`
                  : current
                    ? `${eventTitle(current)} · ${clock(current.at, day)}`
                    : "Ожидает"}
              </Badge>
            </div>
          );
        })}
      </div>
      {!!trip.events?.length && (
        <details>
          <summary className="disclosure learn">
            Журнал водителя · {trip.events.length}
            <span className="disclosure-state" aria-hidden />
          </summary>
          <ol className={s.stops}>
            {trip.events.map((e) => (
              <li key={e.id}>
                {clock(e.at, day)} · {orders.find((o) => o.id === e.orderId)?.number} · {eventTitle(e)} ·{" "}
                {drivers.find((m) => m.id === e.driverId)?.name ?? "Бывший участник"}
              </li>
            ))}
          </ol>
        </details>
      )}
      {canRoute && vehicle && profile && next && !servicing && !trip.finished && (
        <Detour
          key={`${board.revision}:${next.id}`}
          board={board}
          trip={trip}
          day={day}
          orders={orders}
          target={next}
          vehicle={vehicle}
          profile={profile}
        />
      )}
    </article>
  );
}

function Detour({
  board,
  day,
  trip,
  orders,
  target,
  vehicle,
  profile,
}: {
  board: Board;
  day: string;
  trip: Trip;
  orders: Order[];
  target: Order;
  vehicle: Vehicle;
  profile: Profile;
}) {
  const route = $api.useMutation("post", "/routing/route");
  const [chosen, setChosen] = useState<number>();
  const canMap = can(useMe().data, "map.view");
  const works = $api.useQuery(
    "get",
    "/report-data/roadworks",
    { params: { query: { days: 14 } } },
    { enabled: canMap && !!route.data },
  );
  const planned = tripPlan(day, board, vehicle, profile, [target]);
  const params = planned && asVehicle(planned.fields);
  const from = departurePoint(trip, orders, Date.now()) ?? tripDepot(board, trip);
  const result = route.data;
  const depart = route.variables?.body.depart;
  const rows = useMemo(
    () =>
      result && depart
        ? alternatives(
            result,
            (works.data as { works: Work[] } | undefined)?.works,
            target,
            day,
            depart,
            board.planning,
          )
        : [],
    [result, works.data, day, target, depart, board.planning],
  );
  const selected = rows.find((r) => r.index === chosen) ?? rows[0];
  if (!planned || !params || !from) return null;
  return (
    <div className={s.stack}>
      <strong>Варианты до следующей остановки</strong>
      <span>
        {from.label} → {target.point.label}
      </span>
      <p className={s.hint}>
        Отправление по плану или сейчас, если выезд уже состоялся или задержан. Приоритет у точки водителя за последние
        15 минут с точностью до 250 м, затем у последнего адреса доставки и склада.
      </p>
      <div className={s.row}>
        <Button
          isDisabled={route.isPending}
          onPress={() => {
            setChosen(undefined);
            route.mutate({
              body: {
                points: [
                  { lat: from.lat, lon: from.lon },
                  { lat: target.point.lat, lon: target.point.lon },
                ],
                vehicle: params,
                passes: vehiclePasses(vehicle.passes ?? []),
                alternates: 2,
                depart: new Date(
                  trip.started ? Date.now() : Math.max(Date.now(), Date.parse(planned.departure)),
                ).toISOString(),
              },
            });
          }}
        >
          <Route size={16} />
          {route.isPending ? "Проверяем…" : "Проверить объезды"}
        </Button>
        {depart && <span className={s.hint}>Отправление в {clock(depart, day)} МСК</span>}
      </div>
      {route.isError && (
        <p className="notice notice-error" role="alert">
          {problemMessage(route.error)}
        </p>
      )}
      {result && !rows.length && (
        <p role="alert" className="notice notice-error">
          {result.blocked.length ? "Точки в закрытых зонах. Проверьте пропуска." : "Маршрут недоступен."}
        </p>
      )}
      {selected && (
        <>
          <div className={s.grid}>
            {rows.map((r, i) => (
              <button
                type="button"
                className={s.stat}
                onClick={() => setChosen(r.index)}
                key={r.index}
                aria-pressed={selected.index === r.index}
              >
                <span>
                  {r.index === 0 ? "Основной" : `Объезд ${r.index}`}
                  {i === 0 && rows.length > 1 && !r.check && !r.forbidden && !r.closures && r.hits && (
                    <Badge tone="ok">Приоритет</Badge>
                  )}
                </span>
                <strong>{clock(r.arrive, day)}</strong>
                {num(r.route.lengthKm, 1)} км · {Math.ceil(r.route.timeS / 60)} мин{" "}
                {r.cost != null && `· ${num(r.cost)} ₽`}
                {r.late > 0 && <span>Опоздание на {r.late} мин</span>}
                {r.hits && (
                  <span>
                    Работ рядом · {r.hits.length}. Перекрытий · {r.closures}
                  </span>
                )}
                {r.forbidden ? (
                  <Badge tone="crit">Въезд запрещён</Badge>
                ) : r.check ? (
                  <Badge tone="warn">Сверьте зоны</Badge>
                ) : null}
                {r.route.hasToll && <Badge>Платный участок</Badge>}
              </button>
            ))}
          </div>
          <p className={s.hint}>
            {rows.length === 1 ? "Дополнительные пути не найдены. " : ""}Сначала учитываем запреты, перекрытия
            поблизости и полноту проверки зон, затем опоздание, затраты и время движения. В расчёте нет пробок, платы за
            дороги, ожидания и разгрузки.
          </p>
          {selected.hits ? (
            <>
              <p className={s.hint}>
                В пределах 75 м от линии по сводке работ на ближайшие 14 дней. Близость к участку требует проверки
                проезда.
              </p>
              {selected.hits.map((w) => (
                <span key={w.id} className="notice notice-info">
                  {w.closure ? "Перекрытие" : "Работы"} · {w.place || w.title}
                </span>
              ))}
            </>
          ) : (
            <span>
              {canMap && works.isPending
                ? "Проверяем дорожные работы…"
                : "Сводка работ недоступна, перекрытия не проверены."}
            </span>
          )}
          {selected.route.coordinates.length > 1 && <DispatchMap board={board} path={selected.route.coordinates} />}
        </>
      )}
    </div>
  );
}
