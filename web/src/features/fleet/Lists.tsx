import { Boxes, Route, Truck } from "lucide-react";
import { num } from "@/shared/format";
import { Badge, Button, EmptyState, Select, TextField } from "@/shared/ui";
import {
  type Board,
  type Capacity,
  cargo,
  clock,
  deviation,
  type Edit,
  itinerary,
  type Order,
  type Profile,
  today,
  tripDepot,
  tripId,
} from "./dispatch";
import s from "./fleet.module.css";
import { orderFilters, type Summary, tripFilters } from "./shift";

type FilterProps = { summary: Summary; filter: string; setFilter: (s: string) => void };

type Props = {
  board: Board;
  day: string;
  pending: boolean;
  profiles: Profile[];
  save: (edit: Edit) => void;
  ask: (title: string, edit: Edit) => void;
};
const size = (x: Capacity) => `${num(x.kg)} кг · ${num(x.liters / 1000, 3)} м³`;

function Fact({ day, plan, actual }: { day: string; plan: string; actual?: string }) {
  if (!actual) return <span className={s.hint}>План {plan}</span>;
  const late = deviation(actual, day, plan);
  return (
    <span className={s.row}>
      План {plan} · факт {clock(actual, day)}
      <Badge tone={late > 0 ? "warn" : "ok"}>
        {late > 0 ? `+${late} мин` : late === 0 ? "В срок" : `На ${-late} мин раньше`}
      </Badge>
    </span>
  );
}

function Load({ orders, vehicle }: { orders: Order[]; vehicle: Capacity }) {
  const used = cargo(orders);
  return (
    <div className={s.grid}>
      {(["kg", "liters"] as const).map((key) => {
        const ratio = used[key] / vehicle[key];
        const scale = key === "kg" ? 1 : 1000;
        return (
          <div key={key} className={s.meter}>
            <span>
              {num(used[key] / scale, 3)} из {num(vehicle[key] / scale, 3)} {key === "kg" ? "кг" : "м³"} ·{" "}
              {num(ratio * 100, 1)}%
            </span>
            <div className={s.track}>
              <div style={{ width: `${ratio * 100}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Orders({
  board,
  day,
  pending,
  save,
  ask,
  summary,
  filter,
  setFilter,
  query,
  setQuery,
}: Props & FilterProps & { query: string; setQuery: (q: string) => void }) {
  const { assigned } = summary;
  const active = day >= today();
  const source = summary.orders[filter as keyof Summary["orders"]] ?? board.orders;
  const match = query.trim().toLowerCase();
  const rows = match ? source.filter((o) => `${o.number} ${o.point.label}`.toLowerCase().includes(match)) : source;
  const vehicles = board.vehicles
    .filter((v) => !v.offline && !board.trips.some((t) => t.vehicleId === v.id && t.started))
    .map((v) => ({ id: v.id, label: v.name }));
  if (!board.orders.length)
    return (
      <EmptyState title="Заказов на эту дату нет" icon={<Boxes size={22} />}>
        {board.editable && active
          ? "Для приёма заказов выберите склад и нажмите «Заказ»."
          : "Выберите смену из истории."}
      </EmptyState>
    );
  return (
    <div className={s.stack}>
      <div className={s.grid}>
        <TextField type="search" label="Номер или адрес" value={query} onChange={setQuery} />
        <Select label="Показать" value={filter} onChange={setFilter} options={orderFilters} />
      </div>
      {!rows.length && <p role="status">По этим условиям заказов нет.</p>}
      {(query || filter !== "all") && (
        <div className={s.row}>
          <span className={s.hint}>
            Показано {rows.length} из {board.orders.length}
          </span>
          <Button
            size="sm"
            onPress={() => {
              setFilter("all");
              setQuery("");
            }}
          >
            Все заказы
          </Button>
        </div>
      )}
      {rows.map((o) => {
        const trip = assigned.get(o.id);
        const vehicle = board.vehicles.find((v) => v.id === trip?.vehicleId);
        return (
          <article className={s.item} key={o.id}>
            <div className={s.grow}>
              <div className={s.row}>
                <strong>{o.number}</strong>
                {o.canceled ? (
                  <Badge>Отменён</Badge>
                ) : o.delivered ? (
                  <Badge tone="ok">Доставлен</Badge>
                ) : vehicle ? (
                  <Badge tone="info">{vehicle.name}</Badge>
                ) : (
                  <Badge tone="warn">Без машины</Badge>
                )}
              </div>
              <div>{o.point.label}</div>
              <div className={s.hint}>
                {size(o)} · {o.from ? `${o.from}–${o.due}` : `до ${o.due}`}
                {o.serviceMin ? ` · разгрузка ${o.serviceMin} мин` : ""}
              </div>
              {!!board.depots?.length && <span className={s.hint}>Со склада · {tripDepot(board, o)?.label}</span>}
              {!!o.pinned && (
                <span className={s.hint}>
                  Закреплён за машиной · {board.vehicles.find((v) => v.id === o.pinned)?.name}
                </span>
              )}
              {!trip && board.unplanned?.[o.id] && <span>{board.unplanned[o.id]}</span>}
            </div>
            {board.editable && !o.canceled && !trip?.started && (
              <>
                {active && vehicles.length > 0 && !trip && (
                  <div className={s.choice}>
                    <Select
                      label="Закрепить при расчёте"
                      value={o.pinned ?? "auto"}
                      options={[{ id: "auto", label: "Автовыбор" }, ...vehicles]}
                      isDisabled={pending}
                      onChange={(vehicleId) =>
                        save({ action: "pin", id: o.id, vehicleId: vehicleId === "auto" ? "" : vehicleId })
                      }
                    />
                  </div>
                )}
                <div className={s.row}>
                  {active && !trip && o.pinned && (
                    <Button
                      size="sm"
                      isDisabled={pending}
                      onPress={() => save({ action: "assign", id: o.id, vehicleId: o.pinned })}
                    >
                      Назначить без расчёта
                    </Button>
                  )}
                  {vehicle && (
                    <Button size="sm" isDisabled={pending} onPress={() => save({ action: "unassign", id: o.id })}>
                      Снять с рейса
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    isDisabled={pending}
                    onPress={() => ask(`Отменить заказ «${o.number}»?`, { action: "cancel", id: o.id })}
                  >
                    Отменить заказ
                  </Button>
                </div>
              </>
            )}
            {o.delivered && <span className={s.hint}>Доставлено · {clock(o.delivered, day)}</span>}
          </article>
        );
      })}
    </div>
  );
}

export function Runs({
  board,
  day,
  pending,
  profiles,
  save,
  ask,
  review,
  summary,
  filter,
  setFilter,
}: Props & FilterProps & { review: (vehicleId: string) => void }) {
  if (!board.trips.length)
    return (
      <EmptyState title="Рейсов на эту дату нет" icon={<Route size={22} />}>
        Назначьте машину в заказе или распределите свободные заказы автоматически.
      </EmptyState>
    );
  const trips = summary.trips[filter as keyof Summary["trips"]] ?? board.trips;
  const byId = new Map(board.orders.map((o) => [o.id, o]));
  return (
    <div className={s.stack}>
      <div className={s.controls}>
        <div className={s.choice}>
          <Select label="Показать рейсы" options={tripFilters} value={filter} onChange={setFilter} />
        </div>
        {filter !== "all" && <Button onPress={() => setFilter("all")}>Все рейсы</Button>}
      </div>
      {!trips.length && <p role="status">По этим условиям рейсов нет.</p>}
      {trips.map((t) => {
        const v = board.vehicles.find((x) => x.id === t.vehicleId);
        if (!v) return null;
        const profile = profiles.find((p) => p.code === v.profile);
        const orders = t.stops.flatMap((id) => byId.get(id) ?? []);
        const url = profile && itinerary(day, board, v, profile, orders);
        const dispatcher = board.members.find((m) => m.id === t.dispatcher);
        return (
          <article className={s.trip} key={tripId(t)}>
            <div className={s.item}>
              <div className={s.grow}>
                <div className={s.row}>
                  <h3>{v.name}</h3>
                  {t.finished ? (
                    <Badge tone="ok">Завершён · {clock(t.finished, day)}</Badge>
                  ) : t.started ? (
                    <Badge tone="info">В пути</Badge>
                  ) : (
                    <Badge>Запланирован</Badge>
                  )}
                </div>
                <Fact day={day} plan={t.schedule?.departure ?? board.departure} actual={t.started} />
                <span className={s.hint}>{tripDepot(board, t)?.label}</span>
                {t.schedule && (
                  <strong>
                    Возврат {t.schedule.returnAt} · {num(t.schedule.distanceKm, 1)} км
                    {t.schedule.cost ? ` · ${num(t.schedule.cost, 2)} ₽` : ""}
                  </strong>
                )}
              </div>
              {board.editable && !t.finished ? (
                <div className={s.choice}>
                  <Select
                    label="Диспетчер"
                    options={board.members.map((m) => ({ id: m.id, label: m.name }))}
                    value={dispatcher?.id ?? null}
                    isDisabled={pending}
                    onChange={(id) => save({ action: "transfer", dispatcher: id, vehicleId: v.id, tripId: tripId(t) })}
                  />
                </div>
              ) : (
                <span>{dispatcher?.name ?? "Диспетчер недоступен"}</span>
              )}
              <div className={s.row}>
                {url && (
                  <a href={url} target="_blank" rel="noreferrer" className="btn btn-sm">
                    <Route size={15} />
                    Проверить маршрут
                  </a>
                )}
                {!t.started && day >= today() && (
                  <Button size="sm" isDisabled={pending} onPress={() => review(tripId(t))}>
                    {board.editable && day === today() ? "Отметить выезд" : "Проверка рейса"}
                  </Button>
                )}
              </div>
            </div>
            <Load vehicle={v} orders={orders} />
            {!t.started && day === today() && board.editable && (
              <p className={s.hint}>
                «Отметить выезд» откроет проверку загрузки, диспетчера и сроков. Выезд фиксируется после подтверждения.
              </p>
            )}
            <ol className={s.stops}>
              {orders.map((o, i) => (
                <li key={o.id}>
                  <div className={s.item}>
                    <div className={s.grow}>
                      <b>{o.number}</b> · {o.point.label}
                      {t.schedule && (
                        <div className={s.hint}>
                          Обслуживание {t.schedule.stops[i]?.arrival}–{t.schedule.stops[i]?.departure} · срок до {o.due}
                        </div>
                      )}
                      <Fact day={day} plan={t.schedule?.stops[i]?.departure ?? o.due} actual={o.delivered} />
                    </div>
                    {board.editable && t.started && !o.delivered && (
                      <Button
                        size="sm"
                        isDisabled={pending}
                        onPress={() =>
                          ask(`Подтвердить доставку «${o.number}»?`, {
                            action: "deliver",
                            id: o.id,
                            vehicleId: v.id,
                            tripId: tripId(t),
                          })
                        }
                      >
                        Заказ доставлен
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </article>
        );
      })}
    </div>
  );
}

export function Vehicles({ board, profiles, pending, save }: Props) {
  if (!board.vehicles.length)
    return (
      <EmptyState title="В этом пространстве нет машин" icon={<Truck size={22} />}>
        Для планирования укажите грузоподъёмность, вместимость и тип машины.
      </EmptyState>
    );
  return (
    <div className={s.stack}>
      {board.vehicles.map((v) => {
        const trip = board.trips.find((t) => t.vehicleId === v.id && !t.finished);
        return (
          <article className={s.item} key={v.id}>
            <div className={s.grow}>
              <div className={s.row}>
                <strong>{v.name}</strong>
                <Badge tone={v.offline ? "warn" : "ok"}>
                  {v.offline ? "Не используется" : trip ? "Назначена на смену" : "В парке"}
                </Badge>
              </div>
              <div>
                {profiles.find((p) => p.code === v.profile)?.name ?? v.profile} · {size(v)}
              </div>
              {v.passes?.length ? (
                <span className={s.hint}>
                  Пропуска ·{" "}
                  {v.passes
                    .map((p) =>
                      p
                        .replace("mkad", "МКАД")
                        .replace("ttk", "ТТК")
                        .replace("sk", "СК")
                        .replace(":day", " днём")
                        .replace(":night", " ночью"),
                    )
                    .join(", ")}
                </span>
              ) : null}
            </div>
            {board.editable && (
              <Button
                size="sm"
                isDisabled={pending || Boolean(trip && !trip.finished)}
                onPress={() => save({ action: "availability", vehicleId: v.id })}
              >
                {v.offline ? "Вернуть в работу" : "Вывести из работы"}
              </Button>
            )}
          </article>
        );
      })}
    </div>
  );
}
