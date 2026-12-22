import { useState } from "react";
import { z } from "zod";
import { dateTime } from "@/shared/format";
import { useSavedItems, vertex } from "@/shared/savedItems";
import { Button, TextField } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import { Watch } from "../alerts/preset";
import s from "./route.module.css";

const field = z.string().max(48);
const trip = z.object({
  name: z.string().trim().min(1).max(100),
  id: z.string().uuid(),
  points: vertex.array().min(2).max(25),
  names: z.record(z.string().max(80), z.string().max(500)),
  profile: field.nullable(),
  fields: z.object({
    grossT: field,
    payloadT: field,
    axleLoadT: field,
    heightM: field,
    widthM: field,
    lengthM: field,
    ecoClass: field,
    hazmat: field,
  }),
  passes: z.array(z.string().regex(/^(sk|ttk|mkad):(day|night)$/)).max(6),
  depart: z.string().datetime(),
});
export type Journey = Omit<z.infer<typeof trip>, "id" | "name">;
export function Trips({
  current,
  load,
  route,
}: {
  current: Journey;
  load: (t: Journey) => void;
  route?: { timeS: number; coordinates: number[][] };
}) {
  const saved = useSavedItems("trips.v1", trip);
  const [name, setName] = useState("");
  const until =
    route && current.depart ? new Date(Date.parse(current.depart) + route.timeS * 1000).toISOString() : undefined;
  return (
    <details className={s.trips}>
      <summary className="disclosure">Мои маршруты · {saved.items.length}</summary>
      <p className={s.muted}>
        Точки, машина, пропуска и отправление сохраняются в этом браузере. После открытия проверьте дату и постройте
        маршрут заново.
      </p>
      {saved.items.map((t) => (
        <div className={s.trip} key={t.id}>
          <b>{t.name}</b>
          <small>
            {dateTime(t.depart)} · точек {t.points.length} · {t.fields.grossT} т
          </small>
          <div>
            <Button
              size="sm"
              onPress={() => {
                load(t);
                setName(t.name);
                toast.success("Точки и параметры загружены");
              }}
            >
              Открыть
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Удалить маршрут ${t.name}`}
              onPress={() => {
                if (window.confirm(`Удалить маршрут «${t.name}» из этого браузера? Правила оповещений сохранятся.`))
                  saved.write((items) => items.filter((i) => i.id !== t.id));
              }}
            >
              Удалить
            </Button>
          </div>
        </div>
      ))}
      {current.points.length >= 2 && current.depart && (
        <>
          <TextField label="Название маршрута" value={name} onChange={setName} maxLength={100} />
          <Button
            size="sm"
            isDisabled={!name.trim()}
            onPress={() => {
              const names = Object.fromEntries(
                current.points.flatMap((point) => {
                  const key = String(point),
                    title = current.names[key];
                  return title ? [[key, title.slice(0, 500)]] : [];
                }),
              );
              const data = { ...current, names, id: crypto.randomUUID(), name: name.trim() };
              if (saved.write((items) => [data, ...items])) toast.success("Маршрут сохранён в браузере");
            }}
          >
            Сохранить маршрут
          </Button>
          {route && until && Date.parse(until) > Date.now() && (
            <Watch
              name={name.trim() || "Перекрытия по маршруту"}
              coords={route.coordinates}
              scope="corridor"
              from={current.depart}
              until={until}
            />
          )}
        </>
      )}
    </details>
  );
}
