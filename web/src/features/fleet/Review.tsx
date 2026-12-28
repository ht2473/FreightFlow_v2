import { Route } from "lucide-react";
import { $api, problemMessage } from "@/shared/api/client";
import { can, useMe } from "@/shared/auth";
import { num } from "@/shared/format";
import { Badge, Button, Modal } from "@/shared/ui";
import { tripLink } from "../network/itinerary";
import { asVehicle } from "../network/journey";
import { type Board, clock, type Profile, today, tripDepot, tripId, tripPlan, vehiclePasses } from "./dispatch";
import s from "./fleet.module.css";
import { checkRoute, readiness } from "./shift";

export function Review({
  board,
  day,
  id,
  profiles,
  pending,
  close,
  start,
}: {
  board: Board;
  day: string;
  id: string;
  profiles: Profile[];
  pending: boolean;
  close: () => void;
  start: () => void;
}) {
  const allowed = can(useMe().data, "routing.use");
  const check = $api.useMutation("post", "/routing/route");
  const trip = board.trips.find((t) => tripId(t) === id);
  const vehicle = board.vehicles.find((v) => v.id === trip?.vehicleId);
  if (!vehicle || !trip || trip.started)
    return (
      <Modal
        isOpen
        title="Состав смены изменился"
        description="Вернитесь к списку и проверьте состояние рейса."
        onOpenChange={close}
      />
    );
  const profile = profiles.find((p) => p.code === vehicle.profile);
  const now = new Date().toISOString();
  const report = readiness(board, vehicle, trip, day, now, profile);
  const plan = profile && tripPlan(day, board, vehicle, profile, report.orders);
  const params = plan && asVehicle(plan.fields);
  const canStart = board.editable && day === today();
  const departure = check.variables?.body.depart;
  const result = departure && check.data ? checkRoute(check.data, report.orders, day, departure) : null;
  const href = plan && tripLink({ ...plan, departure: departure ?? plan.departure });
  return (
    <Modal
      isOpen
      title={`Проверка рейса · ${vehicle.name}`}
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
      actions={
        <>
          <Button isDisabled={pending} onPress={close}>
            Назад
          </Button>
          {canStart && (
            <Button variant="primary" isDisabled={pending || check.isPending || !!report.errors.length} onPress={start}>
              Подтвердить
            </Button>
          )}
        </>
      }
    >
      <div className={s.stack}>
        <div>
          <strong>
            {tripDepot(board, trip)?.label} · выезд {trip.schedule?.departure ?? board.departure} МСК
          </strong>
          <p>Диспетчер · {report.dispatcher?.name ?? "не назначен"}</p>
          <p>
            {profile?.name ?? vehicle.profile} · остановок {report.orders.length}
          </p>
          <p>
            {num(report.load.kg)} из {num(vehicle.kg)} кг · {num(report.load.liters / 1000, 3)} из{" "}
            {num(vehicle.liters / 1000, 3)} м³
          </p>
        </div>
        {report.errors.length === 0 && (
          <div>
            <Badge tone="ok">Состав и загрузка проверены</Badge>
          </div>
        )}
        {report.errors.map((text) => (
          <p role="alert" key={text} className="notice notice-error">
            {text}
          </p>
        ))}
        {report.warnings.map((text) => (
          <p key={text} className="notice notice-info">
            {text}
          </p>
        ))}
        {allowed && params && plan && !report.errors.length ? (
          <>
            <div className={s.row}>
              <Button
                size="sm"
                isDisabled={check.isPending || pending}
                onPress={() => {
                  const when = Math.max(Math.floor(Date.now() / 60000) * 60000, Date.parse(plan.departure));
                  check.mutate({
                    body: {
                      vehicle: params,
                      points: plan.points.map(([lon, lat]) => ({ lon, lat })),
                      passes: vehiclePasses(plan.passes),
                      depart: new Date(when).toISOString(),
                      alternates: 0,
                    },
                  });
                }}
              >
                <Route size={15} aria-hidden />
                {check.isPending ? "Считаем…" : result ? "Пересчитать сроки" : "Проверить сроки по дорогам"}
              </Button>
              {href && (
                <a className="btn btn-sm" href={href} target="_blank" rel="noreferrer">
                  Маршрут и пропуска
                </a>
              )}
            </div>
            {check.isError && (
              <p className="notice notice-error" role="alert">
                {problemMessage(check.error)}
              </p>
            )}
            {result && departure && (
              <div className={s.stack} role="status">
                {result.warnings.map((text) => (
                  <p key={text} className="notice notice-info">
                    {text}
                  </p>
                ))}
                {result.route && (
                  <strong>
                    Выезд {clock(departure, day)} МСК · {num(result.route.lengthKm, 1)} км
                  </strong>
                )}
                {result.stops.map(({ order, at, late }) => (
                  <div key={order.id} className={s.item}>
                    <span>
                      {order.number} · до {order.due}
                    </span>
                    <Badge tone={late ? "warn" : "ok"}>
                      {late ? "Опоздание" : "Прибытие"} · {clock(at, day)}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
            <p className={s.hint}>
              Отправление по плану или сейчас, если плановое время прошло. Опоздания считаются с точностью до секунды. В
              расчёте учтены указанные пропуска, ожидание и разгрузка. Пробки, перерыв и обратный путь проверяйте
              отдельно.
            </p>
          </>
        ) : (
          !report.errors.length && <p className={s.hint}>Проверьте маршрут и сроки отдельно.</p>
        )}
        {canStart && (
          <p>
            Перед выездом сверьте сроки и пропуска. Подтверждение запишет фактический выезд сейчас. После него изменить
            состав рейса нельзя.
          </p>
        )}
      </div>
    </Modal>
  );
}
