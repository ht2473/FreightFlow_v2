import { useState } from "react";
import { z } from "zod";
import { useSavedItems } from "@/shared/savedItems";
import { Button, TextField } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import { asVehicle, cost, parseRate, passKeys, type Rates, rateFields, vehicleFields } from "./journey";
import s from "./route.module.css";

const savedProfile = z.object({
  name: z.string().trim().min(1).max(80),
  id: z.string().uuid(),
  fields: vehicleFields,
  passes: passKeys,
  rates: rateFields,
});
type Profile = Omit<z.infer<typeof savedProfile>, "id" | "name">;

export function Garage({ current, load }: { current: Profile; load: (profile: Profile) => void }) {
  const saved = useSavedItems("vehicles.v1", savedProfile);
  const [name, setName] = useState("");
  const match = saved.items.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  const valid = asVehicle(current.fields) && cost(current.rates, 0, 0, "");
  return (
    <details className={s.trips}>
      <summary className="disclosure">Мои машины · {saved.items.length}</summary>
      <p className={s.muted}>Размеры, масса, пропуска и тарифы сохраняются для вашего аккаунта в этом браузере.</p>
      {saved.items.map((p) => (
        <div className={s.trip} key={p.id}>
          <b>{p.name}</b>
          <small>
            {p.fields.grossT} т · высота {p.fields.heightM} м · пропусков {p.passes.length}
          </small>
          <div className={s.exports}>
            <Button
              size="sm"
              onPress={() => {
                load(p);
                setName(p.name);
                toast.success("Машина, пропуска и тарифы загружены");
              }}
            >
              Применить
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Удалить машину ${p.name}`}
              onPress={() => {
                if (window.confirm(`Удалить машину «${p.name}» из этого браузера?`))
                  saved.write((items) => items.filter((i) => i.id !== p.id));
              }}
            >
              Удалить
            </Button>
          </div>
        </div>
      ))}
      <TextField label="Название машины" value={name} onChange={setName} maxLength={80} />
      {!valid && <p className={s.muted}>Проверьте параметры машины и тарифы.</p>}
      <Button
        size="sm"
        isDisabled={!valid || !name.trim()}
        onPress={() => {
          if (match && !window.confirm(`Заменить параметры машины «${match.name}»?`)) return;
          const next = { ...current, name: name.trim(), id: match?.id ?? crypto.randomUUID() };
          if (saved.write((items) => [next, ...items.filter((i) => i.id !== next.id)]))
            toast.success("Профиль машины сохранён");
        }}
      >
        {match ? "Обновить машину" : "Сохранить машину"}
      </Button>
    </details>
  );
}

const labels: Record<keyof Rates, string> = {
  consumption: "Расход, л/100 км",
  price: "Топливо, ₽/л",
  perHour: "Работа, ₽/ч",
  perKm: "Пробег, ₽/км",
  fixed: "За рейс, ₽",
};
export function Tariffs({ rates, change }: { rates: Rates; change: (value: Rates) => void }) {
  return (
    <details className={s.trips}>
      <summary className="disclosure">Расход топлива и тарифы</summary>
      <p className={s.muted}>
        Пустые поля не входят в сумму. Время работы включает ожидание и разгрузку. Проезд по платным дорогам укажите
        отдельно для каждого варианта после расчёта.
      </p>
      <div className={s.grid}>
        {(Object.keys(labels) as (keyof Rates)[]).map((k) => (
          <TextField
            key={k}
            label={labels[k]}
            value={rates[k]}
            maxLength={16}
            inputMode="decimal"
            onChange={(v) => change({ ...rates, [k]: v })}
            errorMessage={parseRate(rates[k]) === null ? "Число от 0 до 1 млрд" : undefined}
          />
        ))}
      </div>
    </details>
  );
}
