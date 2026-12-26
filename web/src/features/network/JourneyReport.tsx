import { Link } from "@tanstack/react-router";
import { Download, FolderPlus } from "lucide-react";
import { useState } from "react";
import type { Schemas } from "@/shared/api/client";
import { num } from "@/shared/format";
import { graphWarning } from "@/shared/graphAge";
import { Badge, Button, TextField } from "@/shared/ui";
import { SaveMaterial } from "@/shared/ui/SaveMaterial";
import { travel } from "./compareStops";
import { saveFile } from "./exportRoute";
import { type Itinerary, tripLink } from "./itinerary";
import { clock, cost, parseRate, type Rates, type Stop, timetable } from "./journey";
import { duration, passZoneLabel, pointLabel, zoneName } from "./labels";
import { ProfitCalculator } from "./ProfitCalculator";
import s from "./route.module.css";
import { StopImpact } from "./StopImpact";

const rub = (v: number) => `${num(v, 2)} ₽`;
function compareCost(base: number, total: number) {
  const diff = (Math.round(base * 100) - Math.round(total * 100)) / 100;
  if (diff === 0) return "Затраты совпадают с вариантом 1";
  return `${diff > 0 ? "Экономия" : "Доплата"} ${rub(Math.abs(diff))} к варианту 1`;
}
const caveat =
  "Для всех вариантов действуют параметры одной машины и одни пропуска. Для доступных границ учтены правила на момент отправления. После ожидания и разгрузки время проезда и ограничения заново не рассчитываются. Пробки в реальном времени не учтены.";
const tollInfo = (hasToll?: boolean) =>
  hasToll
    ? "Есть платные участки"
    : hasToll === false
      ? "Платных участков на графе нет"
      : "Нет сведений о платных участках";

export function JourneyReport({
  result,
  selected,
  select,
  plan,
  stops,
  rates,
  at,
  graph,
  names,
}: {
  result: Schemas["RouteResult"];
  selected: number;
  select: (i: number) => void;
  plan: Itinerary;
  stops: Stop[];
  rates: Rates;
  at: string;
  graph?: Schemas["RoutingStatus"];
  names: Record<string, string>;
}) {
  const [fees, setFees] = useState<Record<number, string>>({});
  const charged = Object.values(rates).some((v) => v.trim()) || Object.values(fees).some((v) => v.trim());
  const incompleteFuel = Boolean(rates.price.trim()) !== Boolean(rates.consumption.trim());
  const variants = result.routes.map((line, i) => {
    const schedule = timetable(line.legTimesS ?? (stops.length === 2 ? [line.timeS] : []), stops);
    const fee = fees[i] ?? "";
    const estimate = cost(rates, line.lengthKm, schedule?.elapsed ?? line.timeS, fee);
    const missingFee = !fee.trim() && line.hasToll !== false;
    const zones = result.zones.filter((z) => line.crossedZones?.includes(z.zone));
    const conflict = zones.some((z) => z.forbidden);
    return { line, schedule, estimate, missingFee, fee, index: i, zones, conflict };
  });
  const onTime = variants.filter((v) => v.line.crossedZones && !v.conflict && v.schedule?.late === 0);
  const warning = graphWarning(graph?.graphBuiltAt);
  const unknown = variants.some((v) => !v.line.crossedZones);
  const graphInfo = graph?.graphBuiltAt
    ? `Граф Valhalla от ${clock(graph.graphBuiltAt)} мск, ${graph.graphBuiltAt.slice(0, 4)} г.`
    : "Дата сборки графа неизвестна.";
  const finishMinute = (elapsed: number) => Math.floor((Date.parse(plan.departure) / 1000 + elapsed) / 60);
  const fastest = Math.min(...onTime.map((v) => finishMinute(v.schedule?.elapsed ?? Infinity)));
  const differentFinish = onTime.some((v) => finishMinute(v.schedule?.elapsed ?? Infinity) > fastest);
  const canCompare = charged && !incompleteFuel && onTime.every((v) => v.estimate && !v.missingFee);
  const cheapest = canCompare ? Math.min(...onTime.map((v) => v.estimate?.total ?? Infinity)) : Infinity;
  const base = variants[0];
  const baseTotal = canCompare && base && onTime.includes(base) ? base.estimate?.total : undefined;
  const current = variants[selected];
  const baseTravel = travel(result, selected);
  if (!current) return null;
  const { schedule, estimate, line } = current;
  const atTime = (sec: number) => clock(new Date(Date.parse(plan.departure) + sec * 1000).toISOString());
  const href = tripLink(plan);
  const vehicle = plan.fields;
  const title = `Маршрут · ${clock(plan.departure)} · ${num(line.lengthKm, 1)} км · ${vehicle.grossT} т`;
  const costNote = "Тарифы и общая плата за проезд введены вручную. Пустые поля не входят в сумму.";
  const notes = [graphInfo, ...(warning ? [warning] : []), caveat, costNote];
  const winCount = plan.windows.filter((w) => w.from || w.to).length;
  return (
    <section className={s.result} aria-label="Сравнение маршрутов">
      <h2>{variants.length === 1 ? "Параметры рейса" : "Выбор маршрута"}</h2>
      {warning && <p className="notice notice-info">{warning}</p>}
      {unknown && (
        <p className="notice notice-info">
          Для части маршрутов не удалось проверить все границы. Эти варианты исключены из сравнения по времени и
          затратам.
        </p>
      )}
      {variants.length === 1 && (
        <p className={s.muted}>
          Маршрутизатор вернул один вариант. Для пути с остановками альтернативы доступны не всегда.
        </p>
      )}
      {variants.map(({ line, schedule, index: i, fee, estimate, missingFee, zones, conflict }) => (
        <div className={s.summary} key={`variant-${i}`} data-selected={selected === i}>
          <div className={s.zoneHead}>
            <b>Вариант {i + 1}</b>
            {variants.length > 1 &&
              line.crossedZones &&
              !conflict &&
              differentFinish &&
              schedule?.late === 0 &&
              finishMinute(schedule.elapsed) === fastest && <Badge tone="ok">Ранний финиш</Badge>}
            {onTime.length > 1 &&
              line.crossedZones &&
              !conflict &&
              schedule?.late === 0 &&
              estimate?.total === cheapest && <Badge tone="ok">Минимум затрат</Badge>}
          </div>
          <div>
            {duration(line.timeS)} в пути · {num(line.lengthKm, 1)} км
          </div>
          {schedule && (
            <div>
              Конец рейса {atTime(schedule.elapsed)} · {duration(schedule.elapsed)}
            </div>
          )}
          {schedule && winCount > 0 && (
            <div>
              <Badge tone={schedule.late ? "crit" : "ok"}>
                {schedule.late ? `Опозданий: ${schedule.late}` : "В пределах окон"}
              </Badge>
            </div>
          )}
          <div className={s.muted}>
            {line.crossedZones
              ? zones.length
                ? `Зоны на пути · ${zones.map((z) => passZoneLabel[z.zone]).join(", ")}`
                : "Путь за пределами зон"
              : "Нет полной геометрии зон"}
          </div>
          {conflict && (
            <div role="alert" className="notice notice-error">
              Путь затрагивает закрытые зоны (
              {zones
                .filter((z) => z.forbidden)
                .map((z) => zoneName[z.zone])
                .join(", ")}
              ). Уточните границы и пропуска перед выездом.
            </div>
          )}
          {zones.some((z) => z.unconfirmed) && <div className={s.muted}>Часть правил не подтверждена источником.</div>}
          <div className={s.muted}>{tollInfo(line.hasToll)}</div>
          <TextField
            inputMode="decimal"
            label={`Проезд, ₽ · вариант ${i + 1}`}
            value={fee}
            maxLength={16}
            onChange={(v) => setFees((prev) => ({ ...prev, [i]: v }))}
            errorMessage={parseRate(fee) === null ? "Число от 0 до 1 млрд" : undefined}
          />
          {charged && estimate && (
            <b>
              По введённым ставкам {rub(estimate.total)}
              {rates.consumption.trim() && ` · ${num(estimate.litres, 1)} л`}
            </b>
          )}
          {i > 0 && baseTotal !== undefined && estimate && !conflict && line.crossedZones && schedule?.late === 0 && (
            <div className={s.muted}>{compareCost(baseTotal, estimate.total)}</div>
          )}
          {missingFee && (
            <p className={s.muted}>
              Плата за проезд не учтена. Введите сумму за все участки или 0, если платных дорог нет.
            </p>
          )}
          {variants.length > 1 && (
            <Button
              size="sm"
              variant={selected === i ? "primary" : "default"}
              aria-pressed={selected === i}
              onPress={() => select(i)}
            >
              {selected === i ? `Выбран вариант ${i + 1}` : `Выбрать вариант ${i + 1}`}
            </Button>
          )}
        </div>
      ))}
      {!charged && <p className={s.muted}>Задайте расход и тарифы выше, чтобы посчитать стоимость рейса.</p>}
      {incompleteFuel && <p className={s.muted}>Для стоимости топлива нужны и расход, и цена литра.</p>}
      {variants.length > 1 && (
        <p className={s.muted}>
          Сравнение по времени окончания рейса и сумме затрат учитывает варианты без опозданий и пересечений закрытых
          зон.
          {onTime.some((v) => v.missingFee) && " Для сравнения затрат укажите известную плату за проезд."}
        </p>
      )}
      {schedule ? (
        <details className={s.trips}>
          <summary className="disclosure">Расписание · вариант {selected + 1}</summary>
          <div>A · выезд {atTime(0)} мск</div>
          {schedule.rows.map((row, index) => {
            const label = pointLabel(index + 1, stops.length),
              pt = plan.points[index + 1];
            return (
              <div key={label} className={s.trip}>
                <b>
                  {label} · {names[String(pt)] ?? pt?.map((x) => x.toFixed(5)).join(", ")}
                </b>
                <div>Прибытие {atTime(row.arrival)} мск</div>
                {row.wait > 0 && <div>Ожидание {duration(row.wait)}</div>}
                {row.late > 0 && (
                  <div>
                    <Badge tone="crit">Опоздание {row.late < 60 ? "меньше минуты" : duration(row.late)}</Badge>
                  </div>
                )}
                {row.service > 0 && <div>Обслуживание {duration(row.service)}</div>}
                <div>
                  {index === stops.length - 2 ? "Завершение" : "Выезд"} {atTime(row.end)} мск
                </div>
              </div>
            );
          })}
        </details>
      ) : (
        <p className="notice notice-error">
          Нет времени отдельных участков. Окна не проверены, ожидание и обслуживание не учтены.
        </p>
      )}
      {charged && estimate && (
        <details className={s.trips}>
          <summary className="disclosure">Состав затрат · {rub(estimate.total)}</summary>
          <div>
            Топливо · {num(estimate.litres, 1)} л · {rub(estimate.fuel)}
          </div>
          <div>Работа · {rub(estimate.time)}</div>
          <div>Пробег · {rub(estimate.wear)}</div>
          <div>Проезд · {current.missingFee ? "не учтён" : rub(estimate.fees)}</div>
          <div>За рейс · {rub(estimate.fixed)}</div>
          <p className={s.muted}>{costNote}</p>
        </details>
      )}
      <ProfitCalculator variants={variants} selected={selected} rates={rates} />
      {plan.points.length > 2 && baseTravel && (
        <StopImpact base={baseTravel} variant={selected + 1} plan={plan} stops={stops} rates={rates} names={names} />
      )}
      <details className={s.trips}>
        <summary className="disclosure">Паспорт расчёта</summary>
        <p>
          Расчёт {clock(at)} мск, {at.slice(0, 4)} г. · Valhalla {graph?.version}
        </p>
        <p>
          {graph?.graphBuiltAt
            ? `Граф от ${clock(graph.graphBuiltAt)} мск, ${graph.graphBuiltAt.slice(0, 4)} г.`
            : "Дата сборки графа неизвестна."}
        </p>
        <p>
          Отправление {atTime(0)} мск · точек {plan.points.length} · окон {winCount}
        </p>
        <p>
          Масса {vehicle.grossT} т · грузоподъёмность {vehicle.payloadT || "—"} т · на ось {vehicle.axleLoadT || "—"} т
        </p>
        <p>
          Длина, ширина, высота · {vehicle.lengthM} × {vehicle.widthM} × {vehicle.heightM} м
        </p>
        <p>
          Экокласс {vehicle.ecoClass || "—"} · опасный груз {vehicle.hazmat === "1" ? "да" : "нет"}
        </p>
        <p>
          Пропуска ·{" "}
          {plan.passes
            .map((p) => {
              const [zone, kind] = p.split(":");
              return `${passZoneLabel[zone as keyof typeof passZoneLabel]} ${kind === "day" ? "дневной" : "ночной"}`;
            })
            .join(", ") || "нет"}
        </p>
        <Button
          size="sm"
          onPress={() =>
            saveFile(
              JSON.stringify(
                {
                  at,
                  graph,
                  plan,
                  rates,
                  selectedVariant: selected + 1,
                  variants,
                  zones: result.zones,
                  notes,
                  savingsRub:
                    baseTotal !== undefined && onTime.includes(current) && estimate
                      ? (Math.round(baseTotal * 100) - Math.round(estimate.total * 100)) / 100
                      : undefined,
                },
                null,
                2,
              ),
              "trip.json",
              "application/json",
            )
          }
        >
          <Download size={14} aria-hidden /> Скачать паспорт JSON
        </Button>
      </details>
      <p className={s.muted}>{caveat}</p>
      {href && (
        <>
          <Link className="btn btn-sm" to="/workspaces" search={{ resource: href }}>
            <FolderPlus size={15} aria-hidden />
            Добавить маршрут в проект
          </Link>
          <SaveMaterial
            kind="route"
            title={title}
            href={href}
            passport={`Расчёт ${clock(at)} мск, ${at.slice(0, 4)} г. ${graphInfo} ${warning} ${line.crossedZones ? "" : "Границы зон проверены не полностью."} Вариант ${selected + 1} из ${variants.length}. Точек ${plan.points.length}. В пути ${duration(line.timeS)}. ${schedule ? `Конец рейса ${atTime(schedule.elapsed)} мск. Опозданий ${schedule.late}.` : ""} ${tollInfo(line.hasToll)}. ${current.conflict ? "Путь затрагивает закрытую зону." : ""} ${caveat}`}
          />
          <p className={s.muted}>
            В подборке сохраняются точки, окна, машина, пропуска и отправление без названий и тарифов. При открытии
            повторите расчёт.
          </p>
        </>
      )}
    </section>
  );
}
