import { ArrowDownUp, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchClient, problemMessage } from "@/shared/api/client";
import { num } from "@/shared/format";
import { Badge, Button } from "@/shared/ui";
import { impact, type Travel, travel, withoutStop } from "./compareStops";
import type { Itinerary } from "./itinerary";
import type { Rates, Stop } from "./journey";
import { duration } from "./labels";
import s from "./route.module.css";

type Attempt = { route: Travel } | { error: string };
const batchSize = 5;

function delta(value: number, unit: string, digits: number) {
  const rounded = Math.round(Math.abs(value) * 10 ** digits) / 10 ** digits;
  const sign = rounded === 0 ? "" : value > 0 ? "+" : "−";
  return `${sign}${num(rounded, digits)} ${unit}`;
}

function Comparison({
  base,
  route,
  stops,
  skip,
  rates,
}: {
  base: Travel;
  route: Travel;
  stops: Stop[];
  skip: number;
  rates: Rates;
}) {
  const { change, after, before } = impact(base, route, stops, skip, rates);
  return (
    <>
      <dl className={s.impact}>
        <div>
          <dt>Пробег</dt>
          <dd>{delta(change.km, "км", 2)}</dd>
        </div>
        <div>
          <dt>В пути</dt>
          <dd>{delta(change.drive / 60, "мин", 1)}</dd>
        </div>
        <div>
          <dt>Весь рейс</dt>
          <dd>{change.elapsed === undefined ? "—" : delta(change.elapsed / 60, "мин", 1)}</dd>
        </div>
        <div>
          <dt>Затраты</dt>
          <dd>{change.amount === undefined ? "—" : delta(change.amount, "₽", 2)}</dd>
        </div>
      </dl>
      <p className={s.muted}>
        Без остановки · {num(after.km, 2)} км · {duration(after.drive)} в пути
        {after.elapsed !== undefined && ` · весь рейс ${duration(after.elapsed)}`}
        {after.amount !== undefined && ` · ${num(after.amount, 2)} ₽`}
      </p>
      {change.elapsed === undefined ? (
        <p className={s.muted}>Нет времени по отдельным участкам. Расписание и затраты не сравниваем.</p>
      ) : (
        <p>
          Опоздания · {before.late} → {after.late}
        </p>
      )}
      {route.conflict && <Badge tone="crit">Путь через закрытую зону</Badge>}
      {route.unknown && <p className={s.muted}>Не удалось проверить все границы зон.</p>}
      {route.unconfirmed && <p className={s.muted}>Часть ограничений не подтверждена источником.</p>}
      {route.toll !== false && (
        <p className={s.muted}>{route.toll ? "Есть платные дороги." : "Нет сведений о платных дорогах."}</p>
      )}
    </>
  );
}

export function StopImpact({
  base,
  variant,
  plan,
  stops,
  rates,
  names,
}: {
  base: Travel;
  variant: number;
  plan: Itinerary;
  stops: Stop[];
  rates: Rates;
  names: Record<string, string>;
}) {
  const [results, setResults] = useState<Record<number, Attempt>>({});
  const [current, setCurrent] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);
  const earliest = useRef(0);
  useEffect(() => () => controller.current?.abort(), []);
  const indices = plan.points.slice(1, -1).map((_, i) => i + 1);
  const pending = indices.filter((i) => !results[i]);
  const ready = Object.values(results).filter((x) => "route" in x).length;
  const batch = pending.slice(0, batchSize);
  const run = async (ids: number[]) => {
    if (controller.current) return;
    const control = new AbortController();
    controller.current = control;
    const { signal } = control;
    setMessage("");
    try {
      for (const i of ids) {
        if (signal.aborted) break;
        setCurrent(i);
        // У маршрутизатора отдельный лимит. Запросы отправляем по одному.
        const delay = earliest.current - Date.now();
        if (delay > 0)
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, delay);
            signal.addEventListener(
              "abort",
              () => {
                clearTimeout(timer);
                resolve();
              },
              { once: true },
            );
          });
        if (signal.aborted) break;
        earliest.current = Date.now() + 1050;
        try {
          const { data, error, response } = await fetchClient.POST("/routing/route", {
            body: withoutStop(plan, i),
            signal,
          });
          if (signal.aborted) break;
          const route = data && travel(data);
          const attempt: Attempt = route
            ? { route }
            : {
                error: error
                  ? problemMessage(error)
                  : data?.blocked.length
                    ? "Оставшиеся точки находятся в закрытой зоне."
                    : "Маршрут без остановки не найден.",
              };
          setResults((prev) => ({ ...prev, [i]: attempt }));
          if (response.status === 429 || response.status >= 500 || response.status === 401 || response.status === 403) {
            setMessage("Серия остановлена. Повторите расчёт позже.");
            break;
          }
        } catch (e) {
          if (!signal.aborted) {
            setResults((prev) => ({ ...prev, [i]: { error: problemMessage(e) } }));
            setMessage("Серия остановлена. Проверьте соединение.");
          }
          break;
        }
      }
    } finally {
      if (controller.current === control) {
        controller.current = null;
        setCurrent(null);
      }
    }
  };
  const stop = () => {
    controller.current?.abort();
    controller.current = null;
    setCurrent(null);
    setMessage("Расчёт остановлен. Готовые результаты сохранены до перестроения маршрута.");
  };
  return (
    <details
      className={s.trips}
      onToggle={(e) => {
        if (!e.currentTarget.open && controller.current) stop();
      }}
    >
      <summary className="disclosure">Влияние остановок · {indices.length}</summary>
      <p>
        По очереди исключаем одну промежуточную точку. Остальные посещаем в том же порядке с теми же окнами, машиной и
        пропусками.
      </p>
      <p className={s.muted}>
        Сравниваем первый ответ маршрутизатора без остановки с вариантом {variant}. Минус означает сокращение. Весь рейс
        включает ожидание и обслуживание. Эффекты разных остановок нельзя складывать.
      </p>
      <p className={s.muted}>
        Затраты по введённым ставкам, без платы за дороги в обоих вариантах. Для расчёта введите тариф или расход и цену
        топлива.
      </p>
      {(base.unknown || base.conflict) && (
        <p className="notice notice-info">
          У исходного варианта есть ограничения или не проверены границы. Сравнение справочное.
        </p>
      )}
      <div className={s.zoneHead}>
        <span role="status">
          {current === null ? `Рассчитано · ${ready} из ${indices.length}` : `Расчёт без остановки ${current}…`}
        </span>
        {current !== null ? (
          <Button size="sm" onPress={stop}>
            <Pause size={14} aria-hidden />
            Остановить
          </Button>
        ) : (
          batch.length > 0 &&
          indices.length > 1 && (
            <Button size="sm" onPress={() => void run(batch)}>
              <ArrowDownUp size={14} aria-hidden />
              {pending.length === indices.length && pending.length <= batchSize
                ? "Проверить все"
                : `Проверить ещё · ${batch.length}`}
            </Button>
          )
        )}
      </div>
      {message && (
        <p role="status" className={s.muted}>
          {message}
        </p>
      )}
      {indices.map((i) => {
        const point = plan.points[i];
        const attempt = results[i];
        return (
          <div className={s.trip} key={i}>
            <b>
              Без остановки {i} · {names[String(point)] || point?.map((v) => v.toFixed(5)).join(", ")}
            </b>
            {attempt && "route" in attempt ? (
              <Comparison base={base} route={attempt.route} stops={stops} skip={i} rates={rates} />
            ) : (
              <>
                {attempt && <p className="notice notice-error">{attempt.error}</p>}
                <Button size="sm" isDisabled={current !== null} onPress={() => void run([i])}>
                  {attempt ? <RotateCcw size={14} aria-hidden /> : <Play size={14} aria-hidden />}
                  {current === i ? "Рассчитываем…" : attempt ? "Повторить" : "Рассчитать без остановки"}
                </Button>
              </>
            )}
          </div>
        );
      })}
    </details>
  );
}
