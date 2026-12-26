import { Link } from "@tanstack/react-router";
import type { FeatureCollection } from "geojson";
import { useMemo } from "react";
import { Guard } from "@/app/Guard";
import { $api, problemMessage } from "@/shared/api/client";
import { num } from "@/shared/format";
import { usePageState } from "@/shared/pageTrail";
import { Badge, Button, EmptyState, PageHeader, Section, Select, Skeleton } from "@/shared/ui";
import { Chart } from "@/shared/ui/Chart";
import { NumberField } from "@/shared/ui/fields";
import { Tabs } from "@/shared/ui/navigation";
import { SummaryTable } from "@/shared/ui/SummaryTable";
import { historyMap } from "../analytics/history";
import { MetricMap } from "../analytics/MetricMap";
import { isYearly, periodLabel, useMetrics } from "../analytics/metrics";
import { SeriesView } from "../analytics/SeriesPanel";
import { anomalies, forecast, quarterLabel, quarters, warehousePlan } from "./forecast";
import s from "./forecast.module.css";
import { Network } from "./Network";

export default function ForecastPage() {
  const [tab, setTab] = usePageState("tab", "demand");
  return (
    <Guard permission="analytics.view">
      <PageHeader title="Прогнозирование" subtitle="Складские площади и доступность сети" illustration="forecasting" />
      <Section>
        <Tabs
          label="Прогнозирование"
          selected={tab}
          onChange={setTab}
          items={[
            { id: "demand", title: "Складские площади", content: <Demand /> },
            { id: "permits", title: "Ввод объектов", content: <Permits /> },
            { id: "network", title: "Распределительная сеть", content: <Network /> },
            { id: "anomalies", title: "Аномалии", content: <Outliers /> },
          ]}
        />
      </Section>
    </Guard>
  );
}

type FC = NonNullable<ReturnType<typeof forecast>>;
function Projection({ fc, measure, format = String }: { fc: FC; measure: string; format?: (n: number) => string }) {
  const { history, projection } = fc;
  const last = history.at(-1);
  return (
    <>
      <Chart
        label={`Прогноз · ${measure}`}
        unit={measure}
        labels={[...history, ...projection].map((x) => format(x.year))}
        series={[
          {
            name: "Наблюдения",
            kind: "line",
            color: "acc",
            data: [...history.map((x) => x.value), ...projection.map(() => null)],
          },
          {
            name: "Прогноз",
            kind: "line",
            dashed: true,
            color: "cat2",
            data: [...history.slice(1).map(() => null), last?.value ?? null, ...projection.map((x) => x.value)],
          },
        ]}
        exportName="forecast"
      />
      <p className={s.note}>
        <Badge tone="info">Модель</Badge> {fc.model === "trend" ? "Линейный тренд" : "Последнее значение"}. Средняя
        абсолютная ошибка на один шаг — {num(fc.mae, 1)} {measure} Проверочных периодов — {fc.validation.length}.
      </p>
      <details>
        <summary className="disclosure learn">
          Как проверяли прогноз?
          <span className="disclosure-state" aria-hidden="true" />
        </summary>
        <p className={s.note}>
          Для каждого периода начиная с четвёртого строим прямую по всем предыдущим наблюдениям непрерывного ряда и
          сравниваем с повторением последнего значения. Выбираем метод с меньшей средней абсолютной ошибкой. При
          равенстве сохраняем последнее значение. Отрицательные оценки заменяем нулём. Ошибка измерена на периодах
          отбора модели. Для нескольких шагов вперёд точность может быть ниже.
        </p>
        <p>
          Средняя ошибка тренда — {num(fc.trendMAE, 1)}, повторения — {num(fc.baselineMAE, 1)}.
        </p>
        <SummaryTable
          label="Проверка прогноза по периодам"
          rows={fc.validation.toReversed()}
          rowKey={(v) => String(v.period)}
          columns={[
            { title: "Период", value: (v) => format(v.period) },
            { title: "Факт", numeric: true, value: (v) => v.actual },
            { title: "Тренд", numeric: true, digits: 1, value: (v) => v.trend },
            { title: "Повторение", numeric: true, value: (v) => v.baseline },
          ]}
        />
      </details>
    </>
  );
}

function Demand() {
  const [step, setStep] = usePageState("step", 1);
  const [growth, setGrowth] = usePageState<number | null>("growth", null);
  const [rate, setRate] = usePageState<number | null>("rate", null);
  const [selected, setSelected] = usePageState<string | undefined>("district", undefined);
  const [showAll, setShowAll] = usePageState("showAll", false);
  const query = $api.useQuery("get", "/territories", { params: { query: { kind: "district" } } }, { staleTime: 60000 });
  const geo = $api.useQuery("get", "/metrics/{code}/geo", {
    params: { path: { code: "territory.facilities" }, query: { level: "district" } },
  });
  const { plan, baseYear, known, average } = useMemo(
    () => warehousePlan(query.data ?? [], step, rate ?? undefined, growth ?? undefined),
    [query.data, step, rate, growth],
  );
  const { mapped, areas } = useMemo(() => {
    const mapped = plan.flatMap((x) => (x.gap === undefined ? [] : [{ id: x.id, name: x.name, value: x.gap }]));
    return { mapped, areas: historyMap(geo.data as unknown as FeatureCollection, mapped) };
  }, [geo.data, plan]);
  const focus = plan.find((x) => x.id === selected) ?? plan[0];
  const highlighted = useMemo(() => new Set(focus ? [focus.id] : []), [focus]);
  if (query.isPending) return <Skeleton height={340} />;
  if (query.isError) return <p role="alert">{problemMessage(query.error)}</p>;
  if (!baseYear) return <EmptyState title="Нет данных о населении" />;
  const controls = (
    <>
      <div className={s.controls}>
        <NumberField
          label="Изменение населения в год, %"
          value={growth}
          onChange={setGrowth}
          minValue={-100}
          maxValue={100}
          step={0.1}
        />
        <Button isDisabled={growth === null} onPress={() => setGrowth(null)}>
          Вернуться к модели
        </Button>
      </div>
      <p className={s.note}>
        {growth === null
          ? "По умолчанию прогноз строится по годовым рядам Росстата. Задайте процент, чтобы проверить собственный сценарий для всех районов с населением на базовую дату."
          : "Сценарий по вашему условию. Изменяем численность на заданный процент ежегодно с начислением на итог предыдущего года."}{" "}
        Базовая дата — 1 января {baseYear} года.
      </p>
    </>
  );
  if (!focus)
    return (
      <div className={s.stack}>
        {controls}
        <EmptyState title="Недостаточно данных">
          Для прогноза нужны четыре последовательных года наблюдений. Можно задать изменение населения вручную.
        </EmptyState>
      </div>
    );
  return (
    <div className={s.stack}>
      {controls}
      <div className={s.controls}>
        <Select
          label="Год оценки"
          value={String(step)}
          options={[1, 2, 3, 4, 5].map((x) => ({ id: String(x), label: String(baseYear + x) }))}
          onChange={(x) => setStep(Number(x))}
        />
        <NumberField
          label="Площадь на 1 000 жителей, м²"
          minValue={1}
          maxValue={100000}
          step={1}
          value={rate}
          onChange={setRate}
        />
        <Button isDisabled={rate === null} onPress={() => setRate(null)}>
          По реестру
        </Button>
      </div>
      <p className={s.note}>
        Расчётный ориентир —{" "}
        {rate === null
          ? average > 0
            ? `${num(average, 1)} м² на 1 000 жителей по реестру (районов с полными данными о площади — ${known})`
            : "задайте площадь вручную"
          : `${num(rate)} м² на 1 000 жителей по вашему условию`}
        . Потребность зависит от численности населения. Из неё вычитаем площадь этажей действующих складов и
        холодильников. Пропуски не считаем нулём. Модель не учитывает свободные площади, межрайонные поставки и
        стоимость земли.
      </p>
      <div className={s.cards}>
        <div>
          {growth === null ? "Прогноз" : "Сценарий"} на {baseYear + step} год
          <strong>{num(plan.reduce((a, b) => a + b.fc.estimate, 0))} чел.</strong>
          <small>
            Районов с оценкой населения · {plan.length} из {query.data.length}
          </small>
        </div>
        <div>
          Сумма положительных дефицитов
          <strong>{mapped.length ? `${num(mapped.reduce((a, b) => a + b.value, 0))} м²` : "—"}</strong>
          <small>
            Районов с оценкой · {mapped.length} из {query.data.length}
          </small>
        </div>
      </div>
      <div className={s.layout}>
        <div className={s.stack}>
          <Select
            label="Район"
            options={plan.map((x) => ({ id: x.id, label: x.name }))}
            value={focus.id}
            onChange={setSelected}
          />
          <div className={s.panel}>
            <b>{focus.name}</b>
            <p>
              По реестру {focus.area === undefined ? "площадь известна не для всех складов" : `${num(focus.area)} м²`}.
              Расчётная потребность — {num(focus.need)} м². Идущих дорожных работ по району — {num(focus.works)}.
            </p>
            <p>
              {focus.gap === undefined
                ? "Для рекомендации нужны полная оценка площади и ориентир спроса."
                : focus.gap > 0
                  ? `Проверьте площадки на ${num(focus.gap)} м². Перед выбором участка оцените грузовой подъезд и ограничения.`
                  : "По заданному ориентиру дополнительные площади не требуются."}
            </p>
            <div className={s.actions}>
              <Link className="btn btn-sm" to="/territories/$territoryId" params={{ territoryId: focus.id }}>
                Профиль района
              </Link>
              <Link className="btn btn-sm" to="/site-selection">
                Оценить площадки
              </Link>
            </div>
          </div>
          {"validation" in focus.fc ? (
            <Projection fc={focus.fc} measure="чел." />
          ) : (
            <p>
              Население по сценарию · {num(focus.population)} → {num(focus.fc.estimate)} чел.
            </p>
          )}
        </div>
        <div className={s.stack}>
          <b>Дефицит по районам, м² · {baseYear + step}</b>
          {geo.isPending ? (
            <Skeleton height={340} />
          ) : geo.isError ? (
            <p role="alert">{problemMessage(geo.error)}</p>
          ) : areas.features.length ? (
            <MetricMap
              geo={areas}
              format={(n) => `${num(n)} м²`}
              label="Дефицит площадей"
              highlight={highlighted}
              onSelect={setSelected}
            />
          ) : (
            <p>Для карты нужны полные оценки районов.</p>
          )}
          <p className={s.note}>
            Нажмите район на карте, чтобы посмотреть расчёт. Без заливки показаны районы с недостаточными данными.
          </p>
        </div>
      </div>
      <h2>Очередность проверки районов</h2>
      <SummaryTable
        label="Оценка потребности"
        rows={showAll ? plan : plan.slice(0, 10)}
        rowKey={(x) => x.id}
        columns={[
          { title: "Район", value: (x) => x.name },
          { title: "Оценка, чел.", numeric: true, value: (x) => x.fc.estimate },
          { title: "В реестре, м²", numeric: true, value: (x) => x.area ?? null },
          { title: "Потребность, м²", numeric: true, value: (x) => x.need ?? null },
          { title: "Дефицит, м²", numeric: true, value: (x) => x.gap ?? null },
          { title: "Работы", numeric: true, value: (x) => x.works },
        ]}
      />
      {plan.length > 10 && (
        <Button onPress={() => setShowAll(!showAll)}>{showAll ? "Первые 10" : `Все районы · ${plan.length}`}</Button>
      )}
    </div>
  );
}

function Permits() {
  const [horizon, setHorizon] = usePageState("horizon", 2);
  const query = $api.useQuery("get", "/metrics/{code}", {
    params: { path: { code: "city.commissioning" }, query: { series: true, level: "city", limit: 5000 } },
  });
  if (query.isPending) return <Skeleton height={240} />;
  if (query.isError) return <p role="alert">{problemMessage(query.error)}</p>;
  const points = quarters(query.data.values, new Date().toISOString());
  const fc = forecast(points, horizon);
  const latest = points.at(-1);
  return (
    <div className={s.stack}>
      <h2>Разрешения на ввод логистических объектов Москвы</h2>
      <p className={s.note}>
        В исходном ряду «Ввод объектов в эксплуатацию» учитываем только разрешения с признаком логистики. Суммируем
        полные кварталы с наблюдениями за каждый месяц. Одно разрешение может охватывать несколько зданий. Прогноз
        отражает темп ввода по документам, а не количество работающих складов.
      </p>
      <div className={s.controls}>
        <Select
          label="Горизонт, кварталов"
          value={String(horizon)}
          options={[1, 2, 3, 4].map((v) => ({ id: String(v), label: String(v) }))}
          onChange={(x) => setHorizon(Number(x))}
        />
      </div>
      {latest && (
        <div className={s.cards}>
          <div>
            Последний полный квартал · {quarterLabel(latest.year)}
            <strong>{num(latest.value)}</strong>
          </div>
          <div>
            Оценка {fc && `· ${quarterLabel(fc.target)}`}
            <strong>{num(fc?.estimate, 1)}</strong>
          </div>
        </div>
      )}
      {fc ? (
        <Projection fc={fc} measure="разр." format={quarterLabel} />
      ) : (
        <EmptyState title="Пока недостаточно данных">
          Требуются четыре полных квартала подряд. Всего полных кварталов — {points.length}.
        </EmptyState>
      )}
    </div>
  );
}

function Outliers() {
  const metrics = useMetrics();
  const [chosen, setChosen] = usePageState("indicator", "city.works_active");
  const options = (metrics.data ?? [])
    .filter((m) => m.code.startsWith("city."))
    .map((x) => ({ id: x.code, label: x.title }));
  const code = options.find((x) => x.id === chosen)?.id ?? options[0]?.id;
  const q = $api.useQuery(
    "get",
    "/metrics/{code}/series",
    { params: { path: { code: code ?? "" }, query: { horizon: 12 } } },
    { enabled: Boolean(code) },
  );
  const values = q.data?.points ?? [];
  const annual = isYearly(values);
  const season = annual ? 1 : 12;
  const { rows, tested } = anomalies(values, season);
  if (metrics.isError) return <p role="alert">{problemMessage(metrics.error)}</p>;
  if (!metrics.isPending && !code) return <EmptyState title="Нет городских рядов" />;
  return (
    <div className={s.stack}>
      <Select label="Показатель Москвы" options={options} value={code ?? null} onChange={setChosen} />
      {code && <SeriesView code={code} />}
      <h2>Значения для проверки</h2>
      <p className={s.note}>
        Каждый {annual ? "год" : "месяц"} сравниваем с медианой предыдущих 6–8{" "}
        {annual ? "лет" : "значений того же месяца"}. Отмечаем отклонения более чем на 3,5 медианных абсолютных
        отклонения с коэффициентом 1,4826. При нулевом разбросе отмечаем любое отличие. Заполненные периоды исключены.
        Изменение методики или границ наблюдения тоже может вызвать скачок. Сопоставимых периодов — {tested}.
      </p>
      {q.isPending ? (
        <Skeleton height={90} />
      ) : q.error ? null : !tested ? (
        <p>Для проверки недостаточно наблюдений.</p>
      ) : rows.length ? (
        <SummaryTable
          label="Нетипичные значения"
          rows={rows}
          rowKey={(x) => x.period}
          columns={[
            { title: "Период", value: (x) => periodLabel(x.period, annual) },
            { title: "Значение", numeric: true, digits: 2, value: (x) => x.value },
            { title: "Медиана", numeric: true, digits: 2, value: (x) => x.typical },
            { title: "Разница", numeric: true, digits: 2, value: (x) => x.delta },
          ]}
        />
      ) : (
        <p>На доступных периодах нет отклонений выше порога.</p>
      )}
    </div>
  );
}
