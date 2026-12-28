import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { $api } from "@/shared/api/client";
import { Button, Select } from "@/shared/ui";
import { NumberField } from "@/shared/ui/fields";
import { SummaryTable } from "@/shared/ui/SummaryTable";
import s from "./forecast.module.css";
import { riskRows } from "./risk";

const advice: Record<string, string> = {
  "Уточнить площадь": "Проверьте объекты без оценки площади. Регистрировать их как нулевые нельзя.",
  "Мало наблюдений":
    "Проверьте результат при меньшем горизонте. Для диапазона нужны десять проверок и ненулевой разброс ошибок.",
  "Устойчивый дефицит":
    "Нехватка сохраняется даже на нижней границе. Сравните площадки и проверьте доступность для грузовиков.",
  "Возможен дефицит":
    "При меньшем спросе имеющихся площадей может хватить. Сопоставьте расширение действующих складов и аренду.",
  "Проверить запас": "На верхней границе спроса текущих площадей не хватает. Проверьте резерв соседних районов.",
  "Запас площади":
    "При выбранном ориентире имеющейся площади достаточно даже на верхней границе. Проверьте фактическую загрузку складов.",
};
export function RiskPanel() {
  const [step, setStep] = useState("1");
  const [norm, setNorm] = useState<number | null>(100);
  const [filter, setFilter] = useState("all");
  const query = $api.useQuery("get", "/territories", { params: { query: { kind: "district" } } }, { staleTime: 60000 });
  const rows = useMemo(
    () => (norm && norm > 0 ? riskRows(query.data ?? [], Number(step), norm) : []),
    [query.data, step, norm],
  );
  const visible = rows.filter((r) => filter === "all" || r.risk === filter);
  if (query.isError) return <Button onPress={() => void query.refetch()}>Повторить загрузку территорий</Button>;
  if (query.isPending) return <p role="status">Загружаем территории…</p>;
  return (
    <div className={s.stack}>
      <div className={s.controls}>
        <Select
          label="Горизонт, лет"
          value={step}
          onChange={setStep}
          options={["1", "2", "3", "4", "5"].map((id) => ({ id, label: id }))}
        />
        <NumberField
          label="м² склада на 1 000 жителей"
          minValue={1}
          maxValue={100000}
          step={1}
          value={norm}
          onChange={setNorm}
        />
        <Select
          label="Вывод"
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: "Все районы" },
            ...Object.keys(advice).map((id) => ({ id, label: id + " · " + rows.filter((r) => r.risk === id).length })),
          ]}
        />
      </div>
      {!norm ? (
        <p>Укажите ориентир площади.</p>
      ) : (
        <>
          <p className={s.note}>
            Прогноз на {rows[0]?.fc.target ?? "—"} год · Показано {visible.length} из {rows.length}. Без сопоставимого
            ряда населения — {query.data.length - rows.length}. Ориентир задаёт исследователь. Предложение складских
            площадей остаётся на сегодняшнем уровне.
          </p>
          {filter !== "all" && <p className={s.panel}>{advice[filter]}</p>}
          <details>
            <summary className="disclosure learn">
              <span>Что означают границы и какие действия проверить?</span>
              <span className="disclosure-state" aria-hidden />
            </summary>
            <p>
              Откладываем в обе стороны от прогноза населения 80-й процентиль прошлых абсолютных ошибок на выбранном
              горизонте. Переводим границы в площадь по вашему ориентиру и вычитаем имеющиеся площади. Это проверка
              чувствительности к ошибке прогноза, вероятность дефицита по ней определить нельзя.
            </p>
            {Object.entries(advice).map(([k, v]) => (
              <p key={k}>
                <strong>{k}.</strong> {v}
              </p>
            ))}
          </details>
          <SummaryTable
            label="Риск дефицита складов"
            rows={visible}
            rowKey={(r) => r.id}
            columns={[
              { title: "Район", value: (r) => r.name },
              { title: "Вывод", value: (r) => r.risk },
              { title: "Нижняя, м²", numeric: true, value: (r) => r.low },
              { title: "Дефицит, м²", numeric: true, value: (r) => r.gap ?? null },
              { title: "Верхняя, м²", numeric: true, value: (r) => r.high },
              { title: "Проверок", numeric: true, value: (r) => r.checks },
              { title: "Ошибка спроса, м²", numeric: true, value: (r) => r.error },
              {
                title: "Сравнение с повтором",
                value: (r) => (r.error === null ? "Нет проверок" : r.weak ? "Ошибка выше" : "Ошибка не выше"),
              },
            ]}
          />
          <Link to="/studies">Сравнить территории в исследовании</Link>
        </>
      )}
    </div>
  );
}
