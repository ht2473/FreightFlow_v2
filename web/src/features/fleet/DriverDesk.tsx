import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, LocateFixed, MapPin, Truck, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { problemMessage } from "@/shared/api/client";
import { useMe } from "@/shared/auth";
import { num } from "@/shared/format";
import { Badge, Button, EmptyState, Modal, Select } from "@/shared/ui";
import {
  type Board,
  clock,
  type DriverEvent,
  type DriverPosition,
  dispatch,
  type Order,
  type Trip,
  tripDepot,
  tripId,
} from "./dispatch";
import {
  driverOrders,
  eventTitle,
  issueReasons,
  lastDriverStatus,
  type Queued,
  readQueue,
  saveQueue,
  syncCheck,
} from "./driverQueue";
import s from "./fleet.module.css";

type Props = { board: Board; space: string; day: string };
type Reason = NonNullable<DriverEvent["reason"]>;

export function DriverDesk(props: Props) {
  const me = useMe().data;
  if (!me) return null;
  return <Tasks key={me.id + props.space + props.day} {...props} user={me.id} />;
}

function Tasks({ board, day, space, user }: Props & { user: string }) {
  const storage = `ff-driver:1:${user}:${space}:${day}`;
  const qc = useQueryClient();
  const [online, setOnline] = useState(navigator.onLine);
  const [queue, setQueue] = useState(() => readQueue(storage));
  const [temporary, setTemporary] = useState(false);
  const [error, setError] = useState("");
  const [drop, setDrop] = useState<string>();
  const [chosen, setChosen] = useState("");
  const [confirmation, setConfirmation] = useState<{ trip: Trip; order: Order; kind: "issue" | "delivered" }>();
  const [reason, setReason] = useState<Reason>("closed");
  const first = queue[0];
  const trips = board.trips.filter((t) => t.driverId === user);
  const trip =
    trips.find((t) => tripId(t) === chosen) ??
    trips.find((t) => t.started && !t.finished) ??
    trips.find((t) => !t.finished) ??
    trips[0];
  const vehicleName = (t: Trip) => board.vehicles.find((v) => v.id === t.vehicleId)?.name;
  const orderList = trip ? driverOrders(board, trip) : [];
  const allowed = board.editable && trip?.started && !trip.finished && !!trip.assignment;
  const next = trip && orderList.find((o) => !o.delivered && lastDriverStatus(trip, o, queue)?.kind !== "delivered");
  useEffect(() => {
    const resume = () => {
      setOnline(true);
      setError("");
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
    setTemporary(!saveQueue(storage, queue));
  }, [storage, queue]);
  useEffect(() => {
    if (!first || !online || error) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const sync = async () => {
      const queryKey = ["fleet", space, day];
      const current = await dispatch(space, day, signal);
      if (signal.aborted) return;
      const check = syncCheck(current, user, first);
      let updated = current;
      if (check === "ready") {
        updated = await dispatch(space, day, signal, { ...first, action: "driverEvent", revision: current.revision });
      }
      if (signal.aborted) return;
      await qc.cancelQueries({ queryKey });
      if (signal.aborted) return;
      qc.setQueryData<Board>(queryKey, (prev) => (prev && prev.revision > updated.revision ? prev : updated));
      if (check === "changed") {
        setError("Изменились права, назначение или состояние заказа. Сверьте его с диспетчером.");
        return;
      }
      setQueue((items) => items.filter((i) => i.event.id !== first.event.id));
    };
    void sync().catch((e) => {
      if (!signal.aborted) setError(problemMessage(e));
    });
    return () => controller.abort();
  }, [qc, space, day, user, first, online, error]);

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
    setQueue((items) => [...items, item]);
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
          <WifiOff size={16} /> Отмечайте события в открытой вкладке. После подключения дождитесь отправки всех отметок.
          Не закрывайте и не перезагружайте страницу.
        </p>
      )}
      {first && (
        <div className={s.trip} role="status">
          <strong>В очереди · {queue.length}</strong>
          <span>
            {board.orders.find((o) => o.id === first.event.orderId)?.number ?? "Заказ недоступен"} ·{" "}
            {eventTitle(first.event)} · {clock(first.event.at, day)}
          </span>
          {temporary && <span>Хранилище вкладки недоступно. Оставайтесь здесь до отправки.</span>}
          {error && (
            <>
              <p className="notice notice-error">{error}</p>
              <div className={s.row}>
                <Button isDisabled={!online} onPress={() => setError("")}>
                  Повторить отправку
                </Button>
                <Button onPress={() => setDrop(first.event.id)}>Убрать первую отметку</Button>
              </div>
            </>
          )}
        </div>
      )}
      {trip ? (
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
            <span>Диспетчер · {board.members.find((m) => m.id === trip.dispatcher)?.name ?? "Уточните у команды"}</span>
            <span>
              Выезд · {trip.started ? clock(trip.started, day) : (trip.schedule?.departure ?? board.departure)} МСК
              {trip.finished && ` · Завершён в ${clock(trip.finished, day)}`}
            </span>
            {!trip.started && <p className={s.hint}>Отметки станут доступны после подтверждения выезда диспетчером.</p>}
            {allowed && (
              <Position
                key={trip.assignment}
                board={board}
                day={day}
                space={space}
                trip={trip}
                disabled={!online || !!first}
              />
            )}
          </div>
          {orderList.map((o) => {
            const event = lastDriverStatus(trip, o, queue);
            const done = o.delivered || event?.kind === "delivered";
            const arrived = event?.kind === "arrived" || event?.kind === "unloading";
            return (
              <article className={s.trip} key={o.id}>
                <div className={s.row}>
                  {o === next && <Badge tone="ok">Следующий адрес</Badge>}
                  <strong>{o.number}</strong>
                  <span>{o.from ? `${o.from} – ${o.due}` : `до ${o.due}`}</span>
                  {o.delivered ? (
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
                  {num(o.kg)} кг · {num(o.liters / 1000, 3)} м³ {o.serviceMin ? ` · Разгрузка ${o.serviceMin} мин` : ""}
                </span>
                {allowed && !done && (
                  <div className={s.row}>
                    {!arrived && (
                      <Button variant="primary" onPress={() => record(trip, o, "arrived")}>
                        На месте
                      </Button>
                    )}
                    {event?.kind === "arrived" && (
                      <Button onPress={() => record(trip, o, "unloading")}>Начать разгрузку</Button>
                    )}
                    {arrived && (
                      <Button variant="primary" onPress={() => setConfirmation({ trip, order: o, kind: "delivered" })}>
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
        </>
      ) : (
        <EmptyState title="Нет назначенных рейсов" icon={<Truck size={24} />}>
          Диспетчер назначает водителя в разделе «Диспетчерский центр». Проверьте дату и рабочее пространство.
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
                  setQueue((items) => items.filter((i) => i.event.id !== first.event.id));
                  setError("");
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

function Position({ board, trip, day, space, disabled }: Props & { trip: Trip; disabled: boolean }) {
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
      const key = ["fleet", space, day];
      await qc.cancelQueries({ queryKey: key });
      const updated = await dispatch(space, day, undefined, {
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
