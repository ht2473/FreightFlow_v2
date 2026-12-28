import { CircleHelp, Download } from "lucide-react";
import { useState } from "react";
import { can, useMe } from "@/shared/auth";
import { dateTime, num } from "@/shared/format";
import { Button, Section, TextField } from "@/shared/ui";
import { KpiTile } from "@/shared/ui/KpiTile";
import { Tabs } from "@/shared/ui/navigation";
import { SummaryTable } from "@/shared/ui/SummaryTable";
import type { Assumptions, Link, Network, Plan, Result, Run, Summary } from "./model";
import s from "./modeling.module.css";
import { Resilience } from "./NetworkResilience";

export const label = (l: Link) =>
  l.id ? `${l.name || "Без названия"} · № ${Math.abs(l.id) - 1} ${l.id > 0 ? "→" : "←"}` : l.name;

export function Method({ net }: { net: Network }) {
  return (
    <details className="explanation">
      <summary className="disclosure learn">
        <CircleHelp size={16} aria-hidden />
        Как устроена модель
        <span className="disclosure-state" />
      </summary>
      <p>
        Граф № {net.version} построен {dateTime(net.builtAt)} по OpenStreetMap и дорожным знакам для профиля «
        {net.profile}». Учтены постоянные ограничения и направления проезда. Временные запреты, пропуска и очередь на
        светофорах в модель не входят.
      </p>
      <p>
        В каждом округе берём средние координаты активных объектов реестра и ближайший узел основной связной части графа
        в радиусе 5 км. Используем коридоры кратчайших путей и объездов между этими узлами. Для поиска объездов
        удваиваем стоимость участков первого дерева путей. Вне коридоров могут быть другие варианты проезда.
      </p>
      <p>
        Долю рейсов между разными округами рассчитываем по весу пары Wᵢ × Wⱼ × exp(−tᵢⱼ / T). W — число объектов или
        сумма известных площадей застройки, t — время по исходной сети с пятикратным штрафом за проезд по подъездным
        дорогам, T — заданное время затухания. Пары с нулевым весом исключаем. Матрица одинакова для всех вариантов.
      </p>
      <p>
        Распределяем рейсы пятью равными порциями по кратчайшим путям. Перед каждой порцией пересчитываем время по
        формуле BPR, t = t₀ × (1 + 0,15 × (поток / пропускная способность)⁴). Для двусторонней дороги число полос делим
        пополам с округлением вниз, минимум одна. Если данных нет, принимаем одну полосу. Узким местом считаем
        направление, где отношение потока к доступной пропускной способности достигло 100 %.
      </p>
      <p>
        Транспортная работа за час — сумма произведений потока и длины по направлениям. Время в пути считаем по итоговой
        нагрузке без штрафов, выбросы CO₂ — по заданному среднему расходу в г/км без поправок на простои. При высокой
        перегрузке время служит только для сравнения. Отдельно проверяем изменение спроса и пропускной способности на 20
        %.
      </p>
      <p>
        Вариант развязки меняет время проезда и число полос в одном направлении. Проект дороги добавляет двустороннюю
        связь между узлами округов. На карте она показана схематично. Параметры действуют до ухода со страницы.
      </p>
      {net.excluded.length > 0 && (
        <p>Исключены округа без объектов или отдельного узла в основной сети — {net.excluded.join(", ")}.</p>
      )}
      <SummaryTable
        rows={net.zones}
        label="Центры округов"
        rowKey={(z) => z.name}
        columns={[
          { title: "Округ", value: (z) => z.name },
          { title: "Объекты", numeric: true, value: (z) => z.facilities },
          { title: "Застройка, м²", numeric: true, value: (z) => z.buildings },
          { title: "До узла, м", numeric: true, value: (z) => z.offset },
        ]}
      />
    </details>
  );
}

function Matrix({ net, result, run }: { net: Network; result: Result; run: Run }) {
  const [cell, setCell] = useState(1);
  const n = net.zones.length;
  const max = Math.max(...result.od);
  return (
    <div className={s.stack}>
      <p className="muted">
        Строки — отправление, столбцы — назначение. Значения в рейсах за час. Выберите ячейку, чтобы увидеть результат.
      </p>
      <div className={s.scroll}>
        <table className={s.matrix} aria-label="Матрица корреспонденций">
          <thead>
            <tr>
              <th scope="col">Из / в</th>
              {net.zones.map((z) => (
                <th key={z.node} scope="col">
                  {z.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {net.zones.map((from, i) => (
              <tr key={from.node}>
                <th scope="row">{from.name}</th>
                {net.zones.map((to, j) => {
                  const k = i * n + j,
                    v = result.od[k] ?? 0;
                  return (
                    <td key={to.node}>
                      {i === j ? (
                        "—"
                      ) : (
                        <button
                          type="button"
                          aria-pressed={cell === k}
                          aria-label={`${from.name} → ${to.name}, ${num(v, 2)} рейса в час`}
                          style={{
                            background: `color-mix(in srgb,var(--acc) ${Math.round((v / max) * 32)}%,var(--panel))`,
                          }}
                          onClick={() => setCell(k)}
                        >
                          {run.unserved[k] ? "× " : ""}
                          {num(v, 1)}
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p role="status">
        {net.zones[Math.floor(cell / n)]?.name} → {net.zones[cell % n]?.name} · {num(result.od[cell], 3)} рейса/ч{" "}
        {run.unserved[cell] ? "· × Нет пути в выбранных коридорах" : ""}
      </p>
    </div>
  );
}

export function Ranking({
  run,
  links,
  capacity,
  pick,
}: {
  run: Run;
  links: Link[];
  capacity: number;
  pick: (i: number) => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [critical, setCritical] = useState(false);
  const rows = links
    .map((l, i) => ({ l, i, flow: run.flow[i] ?? 0, cap: (l.lanes || 1) * capacity }))
    .filter(
      ({ l, flow, cap }) => (!critical || flow >= cap) && label(l).toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => b.flow / b.cap - a.flow / a.cap || b.flow - a.flow);
  const size = 8;
  const start = Math.min(page, Math.max(0, Math.floor((rows.length - 1) / size) * size));
  return (
    <div className={s.stack}>
      <div className={s.row}>
        <TextField
          label="Улица или номер участка"
          type="search"
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(0);
          }}
        />
        <Button
          onPress={() => {
            setCritical(!critical);
            setPage(0);
          }}
        >
          {critical ? "Все участки" : "Только узкие места"}
        </Button>
      </div>
      <div className={s.ranking}>
        {rows.slice(start, start + size).map(({ l, i, flow, cap }) => (
          <button key={i} type="button" onClick={() => pick(i)}>
            <span>{label(l)}</span>
            <span className="num">
              {Number.isFinite(l.minutes) ? `${num(flow, 1)} / ${num(cap)} авт./ч` : "Запрет проезда"}
            </span>
            <span className={s.bar}>
              <span
                style={{
                  width: `${Math.min(100, (flow / cap) * 100)}%`,
                  background: flow >= cap ? "var(--crit)" : flow >= 0.8 * cap ? "var(--cat5)" : "var(--acc)",
                }}
              />
            </span>
            <strong className="num">{Number.isFinite(l.minutes) ? `${num((flow / cap) * 100, 1)} %` : "—"}</strong>
          </button>
        ))}
      </div>
      <div className={s.row}>
        <Button size="sm" isDisabled={!start} onPress={() => setPage(start - size)}>
          Назад
        </Button>
        <span role="status">
          {rows.length ? `${start + 1}–${Math.min(start + size, rows.length)} из ${num(rows.length)}` : "Нет участков"}
        </span>
        <Button size="sm" isDisabled={start + size >= rows.length} onPress={() => setPage(start + size)}>
          Далее
        </Button>
      </div>
    </div>
  );
}

function Comparison({ rows }: { rows: (Summary & { name: string })[] }) {
  return (
    <SummaryTable
      rows={rows}
      rowKey={(r) => r.name}
      label="Сопоставление вариантов"
      columns={[
        { title: "Вариант", value: (r) => r.name },
        { title: "Без пути, рейсов", numeric: true, digits: 1, value: (r) => r.lost },
        { title: "Пробег, км", numeric: true, digits: 1, value: (r) => r.km },
        { title: "В пути, авт.·ч", numeric: true, digits: 1, value: (r) => r.hours },
        { title: "Пик, %", numeric: true, digits: 1, value: (r) => r.peak },
        { title: "Узкие места", numeric: true, value: (r) => r.critical },
        { title: "CO₂, кг", numeric: true, digits: 1, value: (r) => r.emissions },
      ]}
    />
  );
}

function save(net: Network, result: Result, input: Assumptions, plans: Plan[]) {
  const text = JSON.stringify({ network: net, input, plans, ...result }, (_k, v) =>
    ArrayBuffer.isView(v) ? Array.from(v as Float64Array) : v === Infinity ? null : v,
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = `freightflow-flows-${net.version}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function Results({
  selected,
  net,
  run,
  result,
  input,
  plans,
  links,
  pick,
}: {
  net: Network;
  run: Run;
  result: Result;
  input: Assumptions;
  plans: Plan[];
  selected: number;
  links: Link[];
  pick: (i: number) => void;
}) {
  const me = useMe();
  return (
    <Section
      title={run.name}
      description="Модель за один час. Для сравнения пробега, времени и выбросов проверьте, что число обслуженных рейсов совпадает."
      actions={
        can(me.data, "exports.create") ? (
          <Button size="sm" onPress={() => save(net, result, input, plans)}>
            <Download size={15} aria-hidden />
            Выгрузить JSON
          </Button>
        ) : undefined
      }
    >
      <div className={s.stack}>
        {run.lost > 0 && (
          <p className="notice notice-error" role="status">
            Для {num(run.lost, 2)} рейсов нет пути в выбранных коридорах. Они исключены из итогов пробега и времени.
          </p>
        )}
        <div className={s.kpis} data-kpi-grid="">
          <KpiTile label="Рейсы" value={run.served} fractionDigits={1} source="Спрос с доступным путём" model />
          <KpiTile label="Пробег" unit="км" value={run.km} source="Сумма по участкам" model />
          <KpiTile label="Узкие места" value={run.critical} source="Загрузка от 100 %" model />
          <KpiTile
            label="Выбросы CO₂"
            unit="кг"
            value={run.emissions}
            fractionDigits={1}
            source={input.factor ? `Коэффициент ${num(input.factor, 2)} г/км` : "Укажите коэффициент выбросов"}
            model
          />
        </div>
        <Tabs
          label="Результаты моделирования"
          items={[
            { id: "comparison", title: "Сравнение", content: <Comparison rows={result.runs} /> },
            {
              id: "resilience",
              title: "Устойчивость",
              content: (
                <Resilience
                  key={JSON.stringify([run.name, input, plans])}
                  net={{ ...net, links }}
                  input={input}
                  od={result.od}
                  run={run}
                  selected={selected}
                  pick={pick}
                />
              ),
            },
            {
              id: "load",
              title: "Нагрузка",
              content: <Ranking key={run.name} run={run} links={links} capacity={input.capacity} pick={pick} />,
            },
            { id: "od", title: "Матрица", content: <Matrix net={net} result={result} run={run} /> },
            {
              id: "variation",
              title: "Чувствительность",
              content: (
                <div className={s.stack}>
                  <p className="muted">Исходная сеть. Изменяем один параметр, сохраняя остальные.</p>
                  <Comparison rows={[...result.runs.slice(0, 1), ...result.sensitivity]} />
                </div>
              ),
            },
          ]}
        />
      </div>
    </Section>
  );
}
