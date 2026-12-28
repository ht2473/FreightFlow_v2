import { useState } from "react";
import { Button, Modal, Select, TextField } from "@/shared/ui";
import { PlaceSearch } from "../network/PlaceSearch";
import type { Board, Edit, Point, Profile } from "./dispatch";
import s from "./fleet.module.css";

export type FormKind = "vehicle" | "order" | "shift" | "depot";
const titles = {
  vehicle: "Добавить машину",
  order: "Принять заказ",
  shift: "Параметры смены",
  depot: "Добавить склад на смену",
};

export function Editor({
  kind,
  board,
  profiles,
  pending,
  error,
  close,
  save,
}: {
  kind: FormKind;
  board: Board;
  profiles: Profile[];
  pending: boolean;
  error?: string;
  close: () => void;
  save: (edit: Edit) => void;
}) {
  const [name, setName] = useState("");
  const [clock, setClock] = useState(kind === "shift" ? board.departure : "");
  const [profile, setProfile] = useState("");
  const [point, setPoint] = useState<Point | undefined>(kind === "shift" ? board.depot : undefined);
  const [kg, setKg] = useState("");
  const [volume, setVolume] = useState("");
  const [depotId, setDepotId] = useState("main");
  const [from, setFrom] = useState("");
  const [service, setService] = useState("0");
  const [passes, setPasses] = useState<string[]>([]);
  const limit = profiles.find((p) => p.code === profile)?.payloadT;
  const liters = Math.round(Number(volume) * 1000);
  const valid =
    (kind === "shift" || kind === "depot" || Boolean(name.trim() && Number(kg) > 0 && liters > 0)) &&
    (kind === "vehicle" ? Boolean(limit && Number(kg) <= limit * 1000) : Boolean(point && (kind === "depot" || clock)));
  return (
    <Modal
      isOpen
      title={titles[kind]}
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
      actions={
        <>
          <Button isDisabled={pending} onPress={close}>
            Отмена
          </Button>
          <Button variant="primary" type="submit" form="fleet-edit" isDisabled={!valid || pending}>
            Сохранить
          </Button>
        </>
      }
    >
      <form
        id="fleet-edit"
        className={s.stack}
        onSubmit={(event) => {
          event.preventDefault();
          if (pending || !valid) return;
          save({
            action: kind,
            name,
            profile,
            point,
            clock,
            kg: Number(kg),
            liters,
            passes,
            depotId: depotId === "main" ? "" : depotId,
            from,
            serviceMin: Number(service),
          });
        }}
      >
        {(kind === "vehicle" || kind === "order") && (
          <TextField
            label={kind === "vehicle" ? "Название или бортовой номер" : "Номер заказа"}
            value={name}
            onChange={setName}
            maxLength={kind === "vehicle" ? 80 : 64}
            isRequired
            description={
              kind === "vehicle" ? "Не указывайте госномер и данные водителя." : "Уникальный номер в пределах смены."
            }
          />
        )}
        {kind === "vehicle" ? (
          <Select
            label="Профиль для расчёта маршрута"
            value={profile || null}
            options={profiles.map((p) => ({ id: p.code, label: p.name }))}
            onChange={(code) => {
              setProfile(code);
              const p = profiles.find((x) => x.code === code);
              if (p) setKg(String(p.payloadT * 1000));
            }}
          />
        ) : (
          <>
            {point ? (
              <div className={s.row}>
                <strong className={s.grow}>{point.label}</strong>
                <Button size="sm" onPress={() => setPoint(undefined)}>
                  Изменить адрес
                </Button>
              </div>
            ) : (
              <PlaceSearch
                label={kind === "order" ? "Адрес доставки" : "Склад отправления"}
                onSelect={(p) => setPoint({ label: p.title, lon: p.point.lon, lat: p.point.lat })}
              />
            )}
            {kind === "order" && board.depot && !!board.depots?.length && (
              <Select
                label="Откуда забрать груз"
                value={depotId}
                options={[
                  { id: "main", label: board.depot.label },
                  ...board.depots.map((d) => ({ id: d.id, label: d.label })),
                ]}
                onChange={setDepotId}
              />
            )}
            <div className={s.grid}>
              {kind === "order" && (
                <label className="field">
                  <span className="label">Доставить с, МСК</span>
                  <input
                    type="time"
                    className="input"
                    value={from}
                    max={clock || undefined}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </label>
              )}
              {kind !== "depot" && (
                <label className="field">
                  <span className="label">{kind === "shift" ? "Плановый выезд, МСК" : "Доставить до, МСК"}</span>
                  <input
                    type="time"
                    className="input"
                    required
                    min={kind === "order" ? board.departure : undefined}
                    value={clock}
                    onChange={(e) => setClock(e.target.value)}
                  />
                </label>
              )}
              {kind === "order" && (
                <label className="field">
                  <span className="label">Разгрузка, мин</span>
                  <input
                    className="input"
                    type="number"
                    step={1}
                    min={0}
                    max={720}
                    value={service}
                    onChange={(e) => setService(e.target.value)}
                  />
                </label>
              )}
            </div>
          </>
        )}
        {(kind === "vehicle" || kind === "order") && (
          <div className={s.grid}>
            <label className="field">
              <span className="label">{kind === "vehicle" ? "Грузоподъёмность" : "Масса"}, кг</span>
              <input
                className="input"
                type="number"
                min={1}
                max={limit ? limit * 1000 : 80000}
                step={1}
                required
                value={kg}
                onChange={(e) => setKg(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="label">{kind === "vehicle" ? "Вместимость" : "Объём"}, м³</span>
              <input
                className="input"
                type="number"
                min={0.001}
                max={500}
                step={0.001}
                required
                value={volume}
                onChange={(e) => setVolume(e.target.value)}
              />
            </label>
          </div>
        )}
        {kind === "vehicle" && (
          <>
            <strong>Действующие пропуска</strong>
            <div className={s.grid}>
              {(["day", "night"] as const).map((period) => (
                <div key={period} className={s.stack}>
                  {Object.entries({ mkad: "МКАД", ttk: "ТТК", sk: "СК" }).map(([zone, label]) => {
                    const key = `${zone}:${period}`;
                    return (
                      <label className={s.row} key={key}>
                        <input
                          type="checkbox"
                          checked={passes.includes(key)}
                          onChange={(e) =>
                            setPasses(e.target.checked ? [...passes, key] : passes.filter((p) => p !== key))
                          }
                        />
                        {label} · {period === "day" ? "день" : "ночь"}
                      </label>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className={s.hint}>Отметьте только подтверждённые пропуска. Перед выездом проверьте срок действия.</p>
          </>
        )}
        {limit && (
          <p className={s.hint}>По профилю до {limit * 1000} кг. Проверьте габариты перед расчётом маршрута.</p>
        )}
        {kind === "order" && clock && clock < board.departure && (
          <p role="alert">Срок раньше выезда ({board.departure}).</p>
        )}
        {error && (
          <p className="notice notice-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
