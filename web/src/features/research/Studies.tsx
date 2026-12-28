import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileSpreadsheet, FlaskConical, Link2, Printer, Save } from "lucide-react";
import { useState } from "react";
import { Guard } from "@/app/Guard";
import { dateTime, num } from "@/shared/format";
import { Badge, Button, PageHeader, Section, Select, TextField } from "@/shared/ui";
import { ConfirmDelete } from "@/shared/ui/ConfirmDelete";
import { NumberField } from "@/shared/ui/fields";
import { SummaryTable } from "@/shared/ui/SummaryTable";
import s from "./studies.module.css";

const defaults = { Level: "district", Norm: 100, Demand: 4, Gap: 4, Access: 1, Stability: 1 };
type Config = typeof defaults;
type Row = {
  ID: string;
  Name: string;
  People: number | null;
  Year: number | null;
  Floor: number | null;
  Area: number;
  Services: number;
  Works: number;
  Warehouses: number;
  Estimated: number;
  Shortage: number | null;
  Score: number | null;
};
type Study = { Method: number; AsOf: string; Config: Config; Rows: Row[] };
type Edition = { ID: string; Title: string; Created: string; Key: string | null; Until: string | null };
type Library = { items: Edition[]; export: boolean; publish: boolean };
const weights = {
  Demand: "Население",
  Gap: "Дефицит площади",
  Access: "Точки обслуживания на км²",
  Stability: "Меньше дорожных работ",
};
const labels = Object.keys(weights) as (keyof typeof weights)[];
const url = "/api/studies";
async function request<T>(body?: object): Promise<T> {
  const res = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "X-FreightFlow-Action": "personal", "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!res.ok)
    throw new Error(
      (await res.json().catch(() => null))?.detail ?? "Не удалось выполнить запрос. Проверьте права и повторите.",
    );
  return res.json();
}
export default function Studies() {
  return (
    <Guard permission="analytics.view">
      <LibraryView />
    </Guard>
  );
}
function LibraryView() {
  const library = useQuery({ queryKey: ["study-library"], queryFn: () => request<Library>() });
  const [config, setConfig] = useState(defaults);
  const [name, setName] = useState("");
  const [source, setSource] = useState("");
  const [active, setActive] = useState("");
  const [query, setQuery] = useState("");
  const [comparison, setComparison] = useState("");
  const [days, setDays] = useState("7");
  const [message, setMessage] = useState("");
  const result = useQuery({
    queryKey: ["study", active],
    queryFn: () => request<Study>({ Action: "open", ID: active }),
    enabled: !!active,
  });
  const before = useQuery({
    queryKey: ["study", comparison],
    queryFn: () => request<Study>({ Action: "open", ID: comparison }),
    enabled: !!comparison,
  });
  const list = library.data?.items ?? [];
  const current = list.find((a) => a.ID === active);
  const base = list.find((a) => a.ID === source);
  const share =
    current?.Key && current.Until && Date.parse(current.Until) > Date.now()
      ? window.location.origin + "/published/" + current.Key
      : "";
  const op = useMutation({
    mutationFn: async (action: string) => {
      setMessage("");
      if (action === "excel" || action === "print") {
        const res = await fetch(url, {
          method: "POST",
          headers: { "X-FreightFlow-Action": "personal", "Content-Type": "application/json" },
          body: JSON.stringify({ Action: action, ID: active }),
        });
        if (!res.ok) throw new Error("Не удалось подготовить документ.");
        const href = URL.createObjectURL(await res.blob());
        const a = document.createElement("a");
        a.href = href;
        a.download = action === "excel" ? "FreightFlow-study.xlsx" : "FreightFlow-study.pdf";
        a.click();
        setTimeout(() => URL.revokeObjectURL(href), 120000);
        return;
      }
      if (action === "save") {
        const id = await request<string>({
          Action: action,
          ID: source || undefined,
          Title: name.trim(),
          Config: config,
        });
        setActive(id);
        setSource(id);
        setComparison("");
        setQuery("");
        setName("");
      } else {
        await request({ Action: action, ID: active, Days: Number(days) });
        if (action === "remove") {
          if (source === active) setSource("");
          setActive("");
          setComparison("");
        }
      }
      await library.refetch();
    },
  });
  const data = result.data;
  const rows = data?.Rows ?? [];
  const top = rows.find((r) => r.Score != null);
  const missing = rows.filter((r) => r.Score === null);
  const filtered = rows.filter((r) => r.Name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const other = before.data;
  const old = new Map(other?.Rows.map((r) => [r.ID, r.Score]));
  const choices = list.map((i) => ({ id: i.ID, label: i.Title + " · " + dateTime(i.Created) }));
  const valid = labels.some((k) => config[k] > 0) && config.Norm > 0;
  const confirm = () => op.mutate("save");
  return (
    <>
      <PageHeader title="Исследования" subtitle="Сравнение территорий для размещения склада" illustration="studies" />
      <Section
        title="Новый расчёт"
        description="Задайте ориентир и веса от 0 до 10. Чем выше вес, тем сильнее критерий влияет на выбор. Ноль исключает его из расчёта."
      >
        <div className={s.stack}>
          <div className={s.grid}>
            <TextField
              label="Название эксперимента"
              placeholder="Например, спрос на склады"
              value={name}
              onChange={setName}
              maxLength={100}
            />
            <Select
              label="Территории"
              value={config.Level}
              onChange={(Level) => {
                setSource("");
                setConfig({ ...config, Level });
              }}
              options={[
                { id: "district", label: "Районы" },
                { id: "okrug", label: "Округа" },
              ]}
            />
            <NumberField
              label="м² склада на 1 000 жителей"
              minValue={1}
              maxValue={100000}
              step={1}
              value={config.Norm || null}
              onChange={(v) => setConfig({ ...config, Norm: v ?? 0 })}
            />
          </div>
          <div className={s.grid}>
            {labels.map((k) => (
              <NumberField
                key={k}
                label={weights[k]}
                value={config[k]}
                minValue={0}
                maxValue={10}
                step={1}
                onChange={(v) => setConfig({ ...config, [k]: v ?? 0 })}
              />
            ))}
          </div>
          <details>
            <summary className="disclosure learn">
              <span>Как считается приоритет?</span>
              <span className="disclosure-state" aria-hidden />
            </summary>
            <p>
              Ориентир задаёт исследователь. Дефицит равен разнице между потребностью жителей и оценкой площади складов,
              минимум 0 м². Если известны площади только части складов, дефицит не определён.
            </p>
            <p>
              Среди территорий с данными по всем выбранным критериям каждый показатель переводим в шкалу 0–1 по минимуму
              и максимуму. Меньшее число работ лучше. При равных значениях все получают 0,5. Умножаем среднее с учётом
              весов на 100. Высокий балл — повод проверить конкретную площадку, подъезды, аренду и ограничения.
            </p>
          </details>
          <div className={s.row}>
            <Button variant="primary" isDisabled={!name.trim() || !valid || op.isPending} onPress={confirm}>
              <Save size={16} />
              Рассчитать и сохранить
            </Button>
            {base ? (
              <>
                <Badge tone="info">Снимок «{base.Title}»</Badge>
                <Button onPress={() => setSource("")}>Взять текущие данные</Button>
              </>
            ) : (
              <span className="muted">Текущая сводка территорий · до 100 расчётов</span>
            )}
            {!valid && <span role="alert">Укажите ориентир и хотя бы один вес.</span>}
          </div>
        </div>
      </Section>
      <Section
        title="Библиотека экспериментов"
        description="Исходные значения и параметры сохраняются вместе с результатом."
      >
        <div className={s.stack}>
          {library.isError ? (
            <Button onPress={() => void library.refetch()}>Повторить загрузку</Button>
          ) : library.isPending ? (
            <p role="status">Загружаем…</p>
          ) : list.length === 0 ? (
            <p>Здесь появится ваш первый расчёт.</p>
          ) : (
            <div className={s.grid}>
              <Select
                label="Результат"
                value={active || "none"}
                onChange={(v) => {
                  setActive(v === "none" ? "" : v);
                  setComparison("");
                  setQuery("");
                  setMessage("");
                }}
                options={[{ id: "none", label: "Выберите расчёт" }, ...choices]}
              />
              {active && (
                <Select
                  label="Сравнить с расчётом"
                  value={comparison || "none"}
                  onChange={(v) => setComparison(v === "none" ? "" : v)}
                  options={[{ id: "none", label: "Без сравнения" }, ...choices.filter((o) => o.id !== active)]}
                />
              )}
            </div>
          )}
          {op.isPending && <p role="status">Выполняем запрос…</p>}
          {op.error && <p role="alert">{op.error.message}</p>}
          {active && result.isPending && <p role="status">Загружаем результат…</p>}
          {(result.error || before.error) && <p role="alert">Не удалось открыть сохранённый результат.</p>}
          {current && data && (
            <>
              <div className={s.row}>
                <Button
                  onPress={() => {
                    setConfig(data.Config);
                    setSource(active);
                    setName((current.Title + " · вариант").slice(0, 100));
                    document.querySelector("main")?.scrollTo(0, 0);
                  }}
                >
                  <FlaskConical size={16} />
                  Повторить на снимке
                </Button>
                {library.data?.export && (
                  <>
                    <Button isDisabled={op.isPending} onPress={() => op.mutate("excel")}>
                      <FileSpreadsheet size={16} />
                      Excel
                    </Button>
                    <Button isDisabled={op.isPending} onPress={() => op.mutate("print")}>
                      <Printer size={16} />
                      Скачать PDF
                    </Button>
                  </>
                )}
                <ConfirmDelete
                  label="Удалить расчёт"
                  description="Снимок будет удалён. Ссылка перестанет открываться."
                  pending={op.isPending}
                  onConfirm={() => op.mutate("remove")}
                />
              </div>
              <p>
                {data.Config.Level === "district" ? "Районы" : "Округа"} · {dateTime(data.AsOf)} · Метод {data.Method} ·{" "}
                {data.Config.Norm} м² на 1 000 человек ·{" "}
                {labels.map((k) => weights[k] + " " + data.Config[k]).join(" · ")}
              </p>
              {top && (
                <div className={s.callout}>
                  <strong>
                    Приоритет для проверки — {top.Name} · {num(top.Score ?? 0, 1)} из 100
                  </strong>
                  <p>
                    Оценено {rows.length - missing.length} из {rows.length}.{" "}
                    <Link to="/territories/$territoryId" params={{ territoryId: top.ID }}>
                      Профиль территории
                    </Link>
                  </p>
                </div>
              )}
              {missing.length > 0 && (
                <p>
                  Без оценки — {missing.length}. Проверьте наличие данных о населении и площади складов. Чтобы включить
                  территории с неполным реестром, повторите расчёт с нулевым весом дефицита.
                </p>
              )}
              {other && (
                <p role="status">
                  {other.Config.Level !== data.Config.Level
                    ? "Выберите расчёт того же уровня территорий."
                    : other.AsOf !== data.AsOf
                      ? "Снимки сделаны в разное время. Изменения могут быть связаны и с данными, и с критериями."
                      : "Сравнение на одном снимке. Из текущего балла вычитается балл второго расчёта."}
                </p>
              )}
              <TextField type="search" label="Поиск по территории" value={query} onChange={setQuery} />
              <SummaryTable<Row>
                label="Приоритет территорий"
                rows={filtered}
                rowKey={(r) => r.ID}
                columns={[
                  { title: "Территория", value: (r) => r.Name },
                  { title: "Балл", numeric: true, digits: 1, value: (r) => r.Score },
                  ...(other?.Config.Level === data.Config.Level
                    ? [
                        {
                          title: "Δ балла",
                          numeric: true,
                          digits: 1,
                          value: (r: Row) => {
                            const prev = old.get(r.ID);
                            return prev != null && r.Score != null ? r.Score - prev : null;
                          },
                        },
                      ]
                    : []),
                  { title: "Дефицит, м²", numeric: true, value: (r) => r.Shortage },
                  { title: "Площадь известна", value: (r) => r.Estimated + " из " + r.Warehouses },
                  { title: "Жители", numeric: true, value: (r) => r.People },
                  {
                    title: "Сервис / км²",
                    numeric: true,
                    digits: 2,
                    value: (r) => (r.Area > 0 ? r.Services / r.Area : null),
                  },
                  { title: "Работы", numeric: true, value: (r) => r.Works },
                ]}
              />
            </>
          )}
        </div>
      </Section>
      {current && (library.data?.publish || share) && (
        <Section
          title="Доступ по ссылке"
          description="Любой получатель увидит название, методику и результаты по всем территориям этого расчёта. Остальная библиотека останется закрытой."
        >
          <div className={s.row}>
            {share ? (
              <>
                <a href={share} target="_blank" rel="noreferrer">
                  Открыть до {dateTime(current.Until ?? "")}
                </a>
                <Button
                  onPress={() =>
                    void navigator.clipboard.writeText(share).then(
                      () => setMessage("Ссылка скопирована"),
                      () => setMessage(share),
                    )
                  }
                >
                  <Link2 size={16} />
                  Скопировать
                </Button>
                <Button
                  isDisabled={op.isPending}
                  onPress={() => {
                    setMessage("");
                    op.mutate("revoke");
                  }}
                >
                  Отозвать ссылку
                </Button>
                <span role="status">{message}</span>
              </>
            ) : (
              <>
                <Select
                  label="Срок доступа"
                  value={days}
                  onChange={setDays}
                  options={[
                    { id: "1", label: "24 часа" },
                    { id: "7", label: "7 дней" },
                    { id: "30", label: "30 дней" },
                  ]}
                />
                <Button isDisabled={op.isPending} onPress={() => op.mutate("share")}>
                  Опубликовать расчёт
                </Button>
              </>
            )}
          </div>
        </Section>
      )}
    </>
  );
}
