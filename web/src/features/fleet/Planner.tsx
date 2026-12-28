import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { problemMessage } from "@/shared/api/client";
import { num } from "@/shared/format";
import { Button, Modal } from "@/shared/ui";
import { type Board, dispatch, type Edit, type Planning, tripDepot, tripId } from "./dispatch";
import s from "./fleet.module.css";

type Props = {
  board: Board;
  space: string;
  day: string;
  pending: boolean;
  error?: string;
  close: () => void;
  save: (edit: Edit) => void;
};

export function Planner({ board, day, space, pending, error, close, save }: Props) {
  const [planning, setPlanning] = useState<Planning>(
    board.planning ?? {
      end: board.departure < "18:00" ? "18:00" : "23:59",
      break: "",
      breakMin: 0,
      reloadMin: 15,
      maxRuns: 3,
      perKm: 0,
      perHour: 0,
    },
  );
  const preview = useMutation({
    mutationFn: () =>
      dispatch(space, day, undefined, { action: "previewRoadPlan", planning, revision: board.revision }),
  });
  const next = preview.data;
  const busy = pending || preview.isPending;
  const ids = new Set(board.trips.map(tripId));
  const trips = next?.trips.filter((t) => !ids.has(tripId(t))) ?? [];
  const missed = next?.orders.filter((o) => next.unplanned?.[o.id]) ?? [];
  const withdrawn = missed.filter((o) => board.trips.some((t) => t.stops.includes(o.id)));
  const update = (patch: Partial<Planning>) => {
    preview.reset();
    setPlanning((prev) => ({ ...prev, ...patch }));
  };
  const number = (
    field: "maxRuns" | "breakMin" | "reloadMin" | "perKm" | "perHour",
    label: string,
    min: number,
    max: number,
    step = 1,
  ) => (
    <label className="field">
      <span className="label">{label}</span>
      <input
        type="number"
        className="input"
        min={min}
        max={max}
        step={step}
        required
        value={Number.isNaN(planning[field]) ? "" : planning[field]}
        onChange={(e) => update({ [field]: e.target.valueAsNumber })}
      />
    </label>
  );
  const charged = planning.perKm > 0 || planning.perHour > 0;
  return (
    <Modal
      isOpen
      title="Распределение по дорогам"
      description={`Выезд ${board.departure} МСК · до 50 точек вместе со складами`}
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      actions={
        <>
          <Button isDisabled={busy} onPress={close}>
            Отмена
          </Button>
          {next && trips.length > 0 ? (
            <Button
              variant="primary"
              isDisabled={busy || next.revision !== board.revision}
              onPress={() => save({ action: "roadPlan", preview: next.preview, planning })}
            >
              {pending ? "Сохраняем…" : "Применить план"}
            </Button>
          ) : (
            <Button type="submit" form="ff-planner" variant="primary" isDisabled={busy}>
              {preview.isPending ? "Рассчитываем…" : "Предпросмотр"}
            </Button>
          )}
        </>
      }
    >
      <form
        id="ff-planner"
        className={s.stack}
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) preview.mutate();
        }}
      >
        <fieldset className={s.stack} style={{ border: 0 }} disabled={busy}>
          <div className={s.grid}>
            <label className="field">
              <span className="label">Возврат до, МСК</span>
              <input
                type="time"
                className="input"
                required
                min={board.departure}
                value={planning.end}
                onChange={(e) => update({ end: e.target.value })}
              />
            </label>
            {number("maxRuns", "Рейсов на машину", 1, 12)}
            {number("reloadMin", "Дозагрузка, мин", 0, 360)}
          </div>
          <div className={s.grid}>
            <label className="field">
              <span className="label">Перерыв с, МСК</span>
              <input
                type="time"
                className="input"
                min={board.departure}
                max={planning.end}
                value={planning.break}
                onChange={(e) =>
                  update({ break: e.target.value, breakMin: e.target.value ? planning.breakMin || 30 : 0 })
                }
              />
            </label>
            {planning.break ? (
              number("breakMin", "Длительность, мин", 1, 180)
            ) : (
              <p className={s.hint}>Оставьте время пустым, если перерыв не нужен.</p>
            )}
          </div>
          <div className={s.grid}>
            {number("perKm", "Тариф, ₽/км", 0, 100000, 0.01)}
            {number("perHour", "Тариф, ₽/ч", 0, 100000, 0.01)}
          </div>
        </fieldset>
        <p className={s.hint}>
          При нулевых тарифах сравнивается время, иначе сумма расходов на пробег и время с ожиданием. У каждой машины
          один склад на смену. Правила въезда и пропуска проверяются на момент начала смены. Сверьте их перед каждым
          выездом. Текущие пробки и плата за дороги в расчёт не входят.
        </p>
        <p className={s.hint}>
          Состав рейсов может измениться. Машины с назначенным водителем, другим диспетчером или отметкой выезда
          сохраняют все рейсы.
        </p>
        {preview.isError && (
          <p role="alert" className="notice notice-error">
            {problemMessage(preview.error)}
          </p>
        )}
        {error && (
          <p role="alert" className="notice notice-error">
            {error}
          </p>
        )}
        {next && (
          <div className={s.stack} role="status">
            <strong>
              Новых рейсов · {trips.length} ·{" "}
              {num(
                trips.reduce((a, t) => a + (t.schedule?.distanceKm ?? 0), 0),
                1,
              )}{" "}
              км
              {charged
                ? ` · ${num(
                    trips.reduce((a, t) => a + (t.schedule?.cost ?? 0), 0),
                    2,
                  )} ₽`
                : ""}
            </strong>
            {next.revision !== board.revision && (
              <p className="notice notice-error">Смена изменилась. Откройте расчёт повторно.</p>
            )}
            {withdrawn.length > 0 && (
              <p className="notice notice-error">
                Будут сняты с рейсов · {withdrawn.map((o) => o.number).join(", ")}. Проверьте назначения перед
                сохранением.
              </p>
            )}
            {missed.map((o) => (
              <div key={o.id}>
                <b>{o.number}</b> · {next.unplanned?.[o.id]}
              </div>
            ))}
            {trips.map((t) => (
              <div key={tripId(t)} className={s.trip}>
                <b>
                  {next.vehicles.find((v) => v.id === t.vehicleId)?.name} · {t.schedule?.departure}–
                  {t.schedule?.returnAt}
                </b>
                <span>
                  {tripDepot(next, t)?.label} · {num(t.schedule?.distanceKm ?? 0, 1)} км
                  {charged ? ` · ${num(t.schedule?.cost ?? 0, 2)} ₽` : ""}
                </span>
                {t.schedule?.stops.map((stop) => (
                  <div className={s.hint} key={stop.id}>
                    {stop.arrival}–{stop.departure} · {next.orders.find((o) => o.id === stop.id)?.number}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </form>
    </Modal>
  );
}
