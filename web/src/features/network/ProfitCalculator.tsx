import { Calculator } from "lucide-react";
import { useState } from "react";
import { num } from "@/shared/format";
import { Badge, Button, TextField } from "@/shared/ui";
import { parseRate, type Rates } from "./journey";
import { emptyQuote, parseAmount, parseQuote, profit, type Quote } from "./profit";
import s from "./route.module.css";

type Variant = {
  index: number;
  line: { lengthKm: number; timeS: number; crossedZones?: string[] };
  estimate: { total: number } | null;
  schedule: { elapsed: number; late: number } | null;
  conflict: boolean;
  missingFee: boolean;
};

const rub = (v: number) => `${num(v, 2)} ₽`;
const percent = (v: number | null) => (v === null ? "—" : `${num(v, 2)} %`);

function missing(v: Variant, rates: Rates, q: Quote) {
  if (!v.estimate) return "Исправьте тарифы или сумму за проезд.";
  if (v.missingFee) return "Укажите плату за проезд выше. Если её нет, введите 0.";
  if (Boolean(rates.price.trim()) !== Boolean(rates.consumption.trim()))
    return "Для топлива укажите расход и цену литра.";
  if (v.estimate.total === 0 && !Object.values(rates).some((x) => x.trim()) && !q.extra.trim())
    return "Задайте затраты в разделе «Расход топлива и тарифы» или укажите дополнительные расходы.";
  if (!v.schedule && parseRate(rates.perHour)) return "Для почасовой ставки нужно полное расписание.";
}

export function ProfitCalculator({
  variants,
  selected,
  rates,
}: {
  variants: Variant[];
  selected: number;
  rates: Rates;
}) {
  const [values, setValues] = useState(emptyQuote);
  const quote = parseQuote(values);
  const current = variants[selected];
  if (!current) return null;
  const field = (key: keyof Quote, label: string) => {
    const value = values[key];
    const n = parseAmount(value);
    const rate = key === "commission" || key === "margin";
    return (
      <TextField
        label={label}
        inputMode="decimal"
        maxLength={16}
        value={value}
        placeholder={key === "revenue" ? "Укажите сумму" : "0"}
        onChange={(v) => setValues((prev) => ({ ...prev, [key]: v }))}
        errorMessage={
          n === null || (rate && n >= 100)
            ? rate
              ? "От 0 до 100 %, не включая 100. До двух знаков после запятой."
              : "Число от 0 до 1 млрд. До двух знаков после запятой."
            : undefined
        }
      />
    );
  };
  const error = missing(current, rates, values);
  const rows = variants.map((v) => ({
    ...v,
    result:
      quote && v.estimate && !missing(v, rates, values)
        ? profit(v.estimate.total, v.line.lengthKm, v.schedule?.elapsed ?? v.line.timeS, quote)
        : null,
  }));
  const r = rows[selected]?.result;
  return (
    <details className={s.trips}>
      <summary className="disclosure">
        <Calculator size={16} aria-hidden />
        Рентабельность рейса
      </summary>
      <p className={s.muted}>
        Вариант {selected + 1} · {num(current.line.lengthKm, 1)} км. Используем тарифы и плату за проезд из расчёта.
        Незаполненные статьи затрат не учитываются.
      </p>
      <div className={s.grid}>
        {field("revenue", "Выручка за рейс, ₽")}
        {field("extra", "Прочие расходы, ₽")}
        {field("commission", "Комиссия с выручки, %")}
        {field("margin", "Целевая маржа, %")}
      </div>
      {(parseRate(values.commission) ?? 0) + (parseRate(values.margin) ?? 0) >= 100 && (
        <p role="alert">Сумма комиссии и целевой маржи должна быть меньше 100 %.</p>
      )}
      {error && <p className={s.muted}>{error}</p>}
      {!error && quote && !r && <p role="alert">Слишком большая сумма. Проверьте расходы и проценты.</p>}
      {r && (
        <div className={s.trip} aria-live="polite">
          <div className={s.zoneHead}>
            <strong>
              {r.earned > 0 ? "Прибыль" : r.earned < 0 ? "Убыток" : "Безубыточность"} · {rub(Math.abs(r.earned))}
            </strong>
            <Badge tone={r.earned < 0 ? "crit" : r.difference < 0 ? "warn" : "ok"}>Маржа {percent(r.margin)}</Badge>
          </div>
          <div>
            Расходы {rub(r.spent)}, включая комиссию {rub(r.commission)}
          </div>
          <div>Рентабельность затрат · {percent(r.returnOnCost)}</div>
          {r.perKm !== null && <div>Результат на км · {rub(r.perKm)}</div>}
          {r.perHour !== null && current.schedule && <div>Результат за час рейса · {rub(r.perHour)}</div>}
          <div>Безубыточная цена · {rub(r.minimum)}</div>
          {quote && quote.margin > 0 && (
            <div>
              Цена для маржи {percent(quote.margin)} · {rub(r.target)}
            </div>
          )}
          {r.difference < 0 && <strong>До расчётной цены не хватает {rub(-r.difference)}</strong>}
          {rows.length > 1 && <div className={s.muted}>При той же выручке и прочих расходах</div>}
          {rows
            .filter((v) => v.index !== selected)
            .map((v) => (
              <div key={v.index}>
                Вариант {v.index + 1} · {v.result ? rub(v.result.earned) : "недостаточно данных"}
                {v.conflict ? " · закрытая зона" : !v.line.crossedZones ? " · зоны не проверены" : ""}
                {!v.schedule ? " · нет расписания" : v.schedule.late > 0 ? " · опоздание" : ""}
              </div>
            ))}
          {(current.conflict || !current.line.crossedZones || !current.schedule || current.schedule.late > 0) && (
            <p className="notice notice-info">
              Проверьте ограничения и расписание. В расчёт не входят штрафы и объезды.
            </p>
          )}
        </div>
      )}
      <p className={s.muted}>
        Прибыль равна выручке за вычетом затрат маршрута, прочих расходов и комиссии. Маржа — доля прибыли в выручке,
        рентабельность — в расходах. Для расчёта цены делим затраты без комиссии на долю выручки, оставшуюся после
        комиссии и целевой маржи. Ставки и суммы остаются в этой форме.
      </p>
      <Button size="sm" onPress={() => setValues(emptyQuote)}>
        Сбросить условия сделки
      </Button>
    </details>
  );
}
