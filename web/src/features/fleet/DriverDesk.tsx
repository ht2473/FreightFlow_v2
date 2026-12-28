import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, LocateFixed, MapPin, Truck, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { isProblem, problemMessage } from "@/shared/api/client";
import { useMe } from "@/shared/auth";
import { num } from "@/shared/format";
import { Badge, Button, EmptyState, Modal, Select } from "@/shared/ui";
import {
  type Board,
  clock,
  type DriverEvent,
  type DriverPosition,
  dispatch,
  drive,
  type Order,
  type Trip,
  tripDepot,
  tripId,
} from "./dispatch";
import {
  appendEvent,
  driverOrders,
  eventTitle,
  issueReasons,
  lastDriverStatus,
  type Queued,
  queueKey,
  readQueue,
  removeEvent,
  syncCheck,
  useDriverQueue,
} from "./driverQueue";
import s from "./fleet.module.css";

type Props = { board?: Board; space: string; day: string; driverOnly?: boolean };
type Shift = { user: string; space: string; day: string; driverOnly?: boolean };
type Reason = NonNullable<DriverEvent["reason"]>;

function shiftKey({ driverOnly, user, space, day }: Shift) {
  return driverOnly ? ["driver", user, space, day] : ["fleet", space, day];
}

export function DriverDesk(props: Props) {
  const me = useMe().data;
  if (!me) return null;
  return <Tasks key={queueKey(me.id, props.space, props.day)} {...props} user={me.id} />;
}

function useDeliveryQueue({ day, space, user, driverOnly }: Shift) {
  const storage = queueKey(user, space, day);
  const qc = useQueryClient();
  const [online, setOnline] = useState(navigator.onLine);
  const { queue, temporary } = useDriverQueue(user, storage);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [retrying, setRetrying] = useState(false);
  // Спорная отметка задерживает только своё назначение. Другие рейсы отправляем по порядку.
  const blocked = new Set(queue.filter((i) => errors[i.event.id]).map((i) => i.assignment));
  const nextId = queue.find((i) => !blocked.has(i.assignment))?.event.id;
  const first = queue[0];
  const retry = () => {
    setErrors({});
    setRetrying(false);
  };
  useEffect(() => {
    const resume = () => {
      setOnline(true);
      setRetrying(false);
    };
    const pause = () => setOnline(false);
    window.addEventListener("online", resume);
    window.addEventListener("offline", pause);
    return () => {
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", pause);
    };
  }, []);
  useEffect(() => {
    if (!retrying || !online) return;
    const timer = window.setTimeout(() => setRetrying(false), 15000);
    return () => window.clearTimeout(timer);
  }, [retrying, online]);
  useEffect(() => {
    if (!nextId || !online || retrying) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const sync = async () => {
      const item = readQueue(storage).find((i) => i.event.id === nextId);
      if (!item || signal.aborted) return;
      const queryKey = shiftKey({ driverOnly, space, day, user });
      const request = driverOnly ? drive : dispatch;
      const current = await request(space, day, signal);
      if (signal.aborted) return;
      const check = syncCheck(current, user, item);
      let updated = current;
      if (check === "ready") {
        updated = await request(space, day, signal, { ...item, action: "driverEvent", revision: current.revision });
      }
      if (signal.aborted) return;
      await qc.cancelQueries({ queryKey });
      if (signal.aborted) return;
      qc.setQueryData<Board>(queryKey, (prev) => (prev && prev.revision > updated.revision ? prev : updated));
      if (check === "changed") {
        setErrors((errors) => ({
          ...errors,
          [nextId]: "Изменились права, назначение или состояние заказа. Сверьте его с диспетчером.",
        }));
        return;
      }
      removeEvent(storage, nextId);
    };
    const task = navigator.locks ? navigator.locks.request(storage, { signal }, sync) : sync();
    void task.catch((e) => {
      if (signal.aborted) return;
      if (e instanceof TypeError || (isProblem(e) && e.status >= 500)) {
        setRetrying(true);
        return;
      }
      const message =
        isProblem(e) && (e.status === 403 || e.status === 404)
          ? "Нет доступа к рейсу. Сверьте назначение с диспетчером."
          : problemMessage(e);
      setErrors((errors) => ({ ...errors, [nextId]: message }));
    });
    return () => controller.abort();
  }, [qc, storage, space, day, user, driverOnly, nextId, online, retrying]);
  return { queue, first, online, temporary, retrying, retry, error: first && errors[first.event.id], storage };
}

function Tasks({ board, day, space, user, driverOnly }: Props & Shift) {
  const { queue, first, online, temporary, retrying, retry, error, storage } = useDeliveryQueue({
    space,
    day,
    user,
    driverOnly,
  });
  const [drop, setDrop] = useState<string>();
  const [chosen, setChosen] = useState("");
  const [confirmation, setConfirmation] = useState<{ trip: Trip; order: Order; kind: "issue" | "delivered" }>();
  const [reason, setReason] = useState<Reason>("closed");
  const trips = board?.trips.filter((t) => t.driverId === user) ?? [];
  const trip =
    trips.find((t) => tripId(t) === chosen) ??
    trips.find((t) => t.started && !t.finished) ??
    trips.find((t) => !t.finished) ??
    trips[0];
  const vehicleName = (t: Trip) => board?.vehicles.find((v) => v.id === t.vehicleId)?.name;
  const orderList = trip && board ? driverOrders(board, trip) : [];
  const allowed = board?.editable && trip?.started && !trip.finished && !!trip.assignment;
  const next =
    trip &&
    orderList.find((o) => !o.delivered && !o.canceled && lastDriverStatus(trip, o, queue)?.kind !== "delivered");

  function record(t: Trip, o: Order, kind: DriverEvent["kind"]) {
    const assignment = t.assignment;
    if (!assignment) return;
    const item: Queued = {
      tripId: tripId(t),
      vehicleId: t.vehicleId,
      assignment,
      event: {
        id: crypto.randomUUID(),
        orderId: o.id,
        kind,
        at: new Date().toISOString(),
        reason: kind === "issue" ? reason : undefined,
      },
    };
    appendEvent(storage, item);
    setConfirmation(undefined);
  }

  return (
    <div className={s.stack}>
      <div className={s.row}>
        <Truck size={18} aria-hidden />
        <strong>Мои рейсы · {trips.length}</strong>
        <Badge tone={online ? "ok" : "warn"}>{online ? "В сети" : "Без связи"}</Badge>
      </div>
      {!online && (
        <p className="notice notice-info" role="status">
          <WifiOff size={16} /> Продолжайте отмечать доставки. Для повторного открытия смены понадобится интернет.
        </p>
      )}
      {first && (
        <div className={s.trip} role="status">
          <strong>В очереди · {queue.length}</strong>
          <span>
            {board?.orders.find((o) => o.id === first.event.orderId)?.number ?? "Заказ недоступен"} ·{" "}
            {eventTitle(first.event)} · {clock(first.event.at, day)}
          </span>
          {temporary ? (
            <p className="notice notice-error">
              Не всё удалось сохранить на устройстве. Не закрывайте и не обновляйте вкладку до отправки.
            </p>
          ) : (
            <span className={s.hint}>
              Отметки сохранены в этом браузере. Если закроете вкладку, снова откройте эту смену под своей учётной
              записью для отправки.
            </span>
          )}
          {retrying && online && !error && (
            <div className={s.row}>
              Связь с сервером прервалась. Повторим отправку автоматически.
              <Button onPress={retry}>Повторить сейчас</Button>
            </div>
          )}
          {error && (
            <>
              <p className="notice notice-error">{error}</p>
              <div className={s.row}>
                <Button isDisabled={!online} onPress={retry}>
                  Повторить отправку
                </Button>
                <Button onPress={() => setDrop(first.event.id)}>Убрать первую отметку</Button>
              </div>
            </>
          )}
        </div>
      )}
      {trip && board ? (
        <>
          {trips.length > 1 && (
            <Select
              label="Выберите рейс"
              value={tripId(trip)}
              onChange={setChosen}
              options={trips.map((t, i) => ({
                id: tripId(t),
                label: `${i + 1} · ${vehicleName(t)} · ${t.schedule?.departure ?? board.departure} · ${t.finished ? "Завершён" : t.started ? "В пути" : "Запланирован"}`,
              }))}
            />
          )}
          <div className={s.trip}>
            <strong>
              {vehicleName(trip)} · {tripDepot(board, trip)?.label}
            </strong>
            {board.members.length > 0 && (
              <span>
                Диспетчер · {board.members.find((m) => m.id === trip.dispatcher)?.name ?? "Уточните у команды"}
              </span>
            )}
            <span>
              Выезд · {trip.started ? clock(trip.started, day) : (trip.schedule?.departure ?? board.departure)} МСК
              {trip.finished && ` · Завершён в ${clock(trip.finished, day)}`}
            </span>
            {!trip.started && <p className={s.hint}>Отметки станут доступны после подтверждения выезда диспетчером.</p>}
            {allowed && (
              <Position
                key={trip.assignment}
                user={user}
                driverOnly={driverOnly}
                board={board}
                day={day}
                space={space}
                trip={trip}
                disabled={!online || !!first}
              />
            )}
          </div>
          <div className={s.deliveries}>
            {orderList.map((o) => {
              const event = lastDriverStatus(trip, o, queue);
              const done = o.delivered || event?.kind === "delivered";
              const arrived = event?.kind === "arrived" || event?.kind === "unloading";
              return (
                <article className={s.trip} key={o.id} aria-current={o === next ? "step" : undefined}>
                  <div className={s.row}>
                    {o === next && <Badge tone="ok">Следующий адрес</Badge>}
                    <strong>{o.number}</strong>
                    <span>{o.from ? `${o.from} – ${o.due}` : `до ${o.due}`}</span>
                    {o.canceled ? (
                      <Badge tone="warn">Отменён</Badge>
                    ) : o.delivered ? (
                      <Badge tone="ok">Доставлено · {clock(o.delivered, day)}</Badge>
                    ) : (
                      event && (
                        <Badge tone={event.kind === "issue" ? "warn" : "neutral"}>
                          {eventTitle(event)} · {clock(event.at, day)}
                        </Badge>
                      )
                    )}
                  </div>
                  <strong>
                    <MapPin size={16} aria-hidden /> {o.point.label}
                  </strong>
                  <span className={s.hint}>
                    {num(o.kg)} кг · {num(o.liters / 1000, 3)} м³{" "}
                    {o.serviceMin ? ` · Разгрузка ${o.serviceMin} мин` : ""}
                  </span>
                  {allowed && !done && !o.canceled && (
                    <div className={`${s.row} ${s.stopActions}`}>
                      {!arrived && (
                        <Button variant="primary" onPress={() => record(trip, o, "arrived")}>
                          На месте
                        </Button>
                      )}
                      {event?.kind === "arrived" && (
                        <Button onPress={() => record(trip, o, "unloading")}>Начать разгрузку</Button>
                      )}
                      {arrived && (
                        <Button
                          variant="primary"
                          onPress={() => setConfirmation({ trip, order: o, kind: "delivered" })}
                        >
                          <CheckCircle2 size={16} />
                          Доставлено
                        </Button>
                      )}
                      <Button onPress={() => setConfirmation({ trip, order: o, kind: "issue" })}>
                        Сообщить о проблеме
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <EmptyState title="Нет назначенных рейсов" icon={<Truck size={24} />}>
          {driverOnly
            ? "Уточните дату и назначение у диспетчера."
            : "Диспетчер назначает водителя в разделе «Диспетчерский центр». Проверьте дату и рабочее пространство."}
        </EmptyState>
      )}
      {confirmation && (
        <Modal
          isOpen
          title={confirmation.kind === "issue" ? "Что произошло?" : "Подтвердить передачу груза?"}
          description={`${confirmation.order.number} · ${confirmation.order.point.label}`}
          onOpenChange={() => setConfirmation(undefined)}
          actions={
            <>
              <Button onPress={() => setConfirmation(undefined)}>Отмена</Button>
              <Button
                variant="primary"
                onPress={() => record(confirmation.trip, confirmation.order, confirmation.kind)}
              >
                Подтвердить
              </Button>
            </>
          }
        >
          {confirmation.kind === "issue" ? (
            <Select
              label="Причина"
              options={Object.entries(issueReasons).map(([id, label]) => ({ id, label }))}
              value={reason}
              onChange={(v) => setReason(v as Reason)}
            />
          ) : (
            <p>После подтверждения заказ будет закрыт. Время передачи запишется по часам устройства.</p>
          )}
        </Modal>
      )}
      {drop && first && drop === first.event.id && error && (
        <Modal
          isOpen
          title="Удалить отметку из очереди?"
          description="Диспетчер не получит эту отметку. Действие нельзя отменить."
          onOpenChange={() => setDrop(undefined)}
          actions={
            <>
              <Button onPress={() => setDrop(undefined)}>Назад</Button>
              <Button
                variant="primary"
                onPress={() => {
                  removeEvent(storage, first.event.id);
                  setDrop(undefined);
                }}
              >
                Удалить
              </Button>
            </>
          }
        />
      )}
    </div>
  );
}

function Position({
  board,
  trip,
  day,
  space,
  disabled,
  user,
  driverOnly,
}: Shift & { board: Board; trip: Trip; disabled: boolean }) {
  const qc = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function publish(clear: boolean) {
    setPending(true);
    setError("");
    try {
      let position: DriverPosition | undefined;
      if (!clear) {
        const fix = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            timeout: 15000,
            maximumAge: 0,
            enableHighAccuracy: true,
          }),
        );
        position = {
          lon: fix.coords.longitude,
          lat: fix.coords.latitude,
          accuracy: fix.coords.accuracy,
          at: new Date(fix.timestamp).toISOString(),
        };
      }
      const key = shiftKey({ driverOnly, space, day, user });
      await qc.cancelQueries({ queryKey: key });
      const request = driverOnly ? drive : dispatch;
      const updated = await request(space, day, undefined, {
        action: "driverPosition",
        assignment: trip.assignment,
        position,
        vehicleId: trip.vehicleId,
        tripId: tripId(trip),
        revision: board.revision,
      });
      qc.setQueryData<Board>(key, (prev) => (prev && prev.revision > updated.revision ? prev : updated));
    } catch (e) {
      setError(
        typeof e === "object" && e !== null && "code" in e && typeof e.code === "number"
          ? "Координаты недоступны. Проверьте разрешение на определение местоположения."
          : problemMessage(e),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <p className={s.hint}>
        По желанию передайте текущую точку участникам с доступом к смене. Передача однократная. Точка удалится при смене
        водителя или завершении рейса.
      </p>
      <div className={s.row}>
        <Button isDisabled={pending || disabled || !navigator.geolocation} onPress={() => void publish(false)}>
          <LocateFixed size={16} />
          {pending ? "Подождите…" : "Передать мою точку"}
        </Button>
        {trip.position && (
          <>
            <span>
              Передано в {clock(trip.position.at, day)} · ±{Math.ceil(trip.position.accuracy)} м
            </span>
            <Button isDisabled={pending || disabled} onPress={() => void publish(true)}>
              Убрать точку
            </Button>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
    </>
  );
}
