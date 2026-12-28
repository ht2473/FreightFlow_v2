import { useQuery } from "@tanstack/react-query";
import { Link as RouterLink } from "@tanstack/react-router";
import { ArrowLeftRight, Calculator, MapPinned, Network as NetworkIcon, RefreshCw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Guard } from "@/app/Guard";
import { problemMessage, redirectToLogin } from "@/shared/api/client";
import { dateTime, num } from "@/shared/format";
import { Badge, Button, EmptyState, IconButton, PageHeader, Section, Select, Skeleton, TextField } from "@/shared/ui";
import { NumberField } from "@/shared/ui/fields";
import { Editor } from "./Editor";
import { LoadMap } from "./LoadMap";
import { type Assumptions, applyPlan, type Network, type Plan, type Point, type Reply, type Result } from "./model";
import s from "./modeling.module.css";
import { label, Method, Results } from "./Results";

export default function ModelingPage() {
  return (
    <Guard permission="analytics.view">
      <Guard permission="routing.use">
        <Guard permission="map.view">
          <PageHeader
            title="Грузопотоки"
            subtitle="Спрос, загрузка сети и сравнение проектов"
            illustration="modeling"
            actions={
              <RouterLink className="btn btn-sm" to="/network/analysis">
                <NetworkIcon size={15} aria-hidden />
                Анализ сети
              </RouterLink>
            }
          />
          <Data />
        </Guard>
      </Guard>
    </Guard>
  );
}

function Data() {
  const query = useQuery<Network>({
    queryKey: ["modeling", "network"],
    queryFn: async ({ signal }) => {
      const res = await fetch("/api/modeling/network", { signal });
      if (res.status === 401) redirectToLogin();
      if (!res.ok) throw await res.json();
      return res.json();
    },
    retry: false,
    staleTime: 600000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (query.isPending)
    return (
      <Section
        title="Подготовка путей между округами"
        description="Ищем кратчайшие пути и варианты объезда по графу грузового транспорта."
      >
        <Skeleton height={150} />
      </Section>
    );
  if (!query.data)
    return (
      <Section>
        <EmptyState
          title="Сеть для расчёта недоступна"
          action={
            <Button onPress={() => void query.refetch()}>
              <RefreshCw size={15} aria-hidden />
              Повторить
            </Button>
          }
        >
          {problemMessage(query.error)}
        </EmptyState>
      </Section>
    );
  return <Workspace key={query.dataUpdatedAt} net={query.data} />;
}

function Workspace({ net }: { net: Network }) {
  const [trips, setTrips] = useState<number | null>(null),
    [capacity, setCapacity] = useState<number | null>(null);
  const [factor, setFactor] = useState<number | null>(null),
    [decay, setDecay] = useState<number | null>(30);
  const [weight, setWeight] = useState<Assumptions["weight"]>("facilities");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ input: Assumptions; plans: Plan[]; result: Result } | null>(null);
  const [active, setActive] = useState(0),
    [index, pick] = useState(-1);
  const [focus, setFocus] = useState<{ point: Point | null }>();
  const [search, filter] = useState("");
  const worker = useRef<Worker | null>(null);
  const mapArea = useRef<HTMLDivElement>(null);
  const resultArea = useRef<HTMLDivElement>(null);
  useEffect(
    () => () => {
      worker.current?.terminate();
    },
    [],
  );
  const invalid = plans.some(
    (p) =>
      !p.name.trim() ||
      p.name.trim() === "Исходная сеть" ||
      plans.filter((a) => a.name.trim() === p.name.trim()).length > 1,
  );
  const input: Assumptions | null = trips && capacity && decay ? { trips, capacity, factor, decay, weight } : null;
  const stale = report && (report.plans !== plans || JSON.stringify(input) !== JSON.stringify(report.input));
  const run = report?.result.runs[active];
  const links = useMemo(() => applyPlan(net, report?.plans[active - 1]?.changes ?? []), [net, report, active]);
  const selected = links[index];
  function showOnMap(i: number) {
    pick(i);
    setFocus({ point: links[i]?.point ?? null });
  }
  const reverse = selected?.id ? links.findIndex((l) => l.id === -selected.id) : -1;
  const matches = search.trim()
    ? links
        .map((l, i) => ({ id: String(i), label: label(l) }))
        .filter((l) => l.label.toLowerCase().includes(search.trim().toLowerCase()))
        .slice(0, 20)
    : [];
  function stop() {
    worker.current?.terminate();
    worker.current = null;
    setBusy(false);
  }
  function start() {
    if (!input || busy || invalid) return;
    setError("");
    function fail() {
      stop();
      setError("Не удалось запустить расчёт. Повторите попытку.");
    }
    try {
      const w = new Worker(new URL("./model.worker.ts", import.meta.url), { type: "module" });
      worker.current = w;
      w.onmessage = ({ data }: MessageEvent<Reply>) => {
        stop();
        if ("error" in data) {
          setError(data.error);
          return;
        }
        setReport({ input, plans, result: data });
        setActive(plans.length);
        pick((i) => (i < net.links.length ? i : -1));
        requestAnimationFrame(() => resultArea.current?.scrollIntoView({ block: "start" }));
      };
      w.onerror = fail;
      setBusy(true);
      w.postMessage({ net, plans, input });
    } catch {
      fail();
    }
  }
  return (
    <>
      <Section
        title="Условия расчёта"
        description={`${net.profile} · Граф от ${dateTime(net.builtAt)} · Округов в модели — ${net.zones.length}`}
        actions={<Badge tone="info">Модельный час</Badge>}
      >
        <div className={s.stack}>
          <Method net={net} />
          <div className={s.fields}>
            <NumberField
              label="Межокружные рейсы"
              value={trips}
              onChange={setTrips}
              minValue={1}
              maxValue={100000}
              unit="рейс/ч"
            />
            <NumberField
              label="Доступно на полосу"
              value={capacity}
              onChange={setCapacity}
              minValue={1}
              maxValue={10000}
              unit="авт./ч"
            />
            <NumberField
              label="Выбросы CO₂"
              value={factor}
              onChange={setFactor}
              minValue={0.1}
              maxValue={10000}
              unit="г/км"
              step={0.1}
            />
            <NumberField
              label="Время затухания"
              value={decay}
              onChange={setDecay}
              minValue={1}
              maxValue={240}
              unit="мин"
            />
            <Select
              label="Вес округа"
              options={[
                { id: "facilities", label: "Число объектов" },
                { id: "buildings", label: "Площадь застройки" },
              ]}
              value={weight}
              onChange={(v) => setWeight(v === "facilities" ? v : "buildings")}
            />
          </div>
          <p className="muted">
            Укажите спрос и пропускную способность, доступную грузовикам после учёта прочего движения. Чем меньше время
            затухания, тем выше доля коротких рейсов. Коэффициент CO₂ можно пропустить.
          </p>
        </div>
      </Section>
      <Section
        title="Сеть между округами"
        description="Нажмите на линию и приблизьте карту, чтобы выбрать направление. Стрелка у номера показывает ход по линии OSM или против него."
        actions={
          report ? (
            <Select
              label="На карте"
              value={String(active)}
              onChange={(i) => {
                setActive(Number(i));
                pick((i) => (i < net.links.length ? i : -1));
              }}
              options={report.result.runs.map((r, i) => ({ id: String(i), label: r.name }))}
            />
          ) : undefined
        }
      >
        <div ref={mapArea} className={s.stack}>
          {stale && (
            <p role="status" className="notice notice-info">
              Условия изменились. На карте и в итогах остаётся предыдущий расчёт.
            </p>
          )}
          <div className={s.split}>
            <div className={s.stack}>
              <LoadMap
                net={net}
                links={links}
                run={run}
                capacity={report?.input.capacity ?? 1}
                index={index}
                focus={focus}
                pick={pick}
              />
              <div className={s.fields}>
                <TextField label="Найти улицу или участок" type="search" value={search} onChange={filter} />
                {search.trim() &&
                  (matches.length ? (
                    <Select
                      label="Совпадения · первые 20"
                      options={matches}
                      value={matches.some((m) => m.id === String(index)) ? String(index) : null}
                      onChange={(id) => showOnMap(Number(id))}
                    />
                  ) : (
                    <p className="muted">Нет совпадений</p>
                  ))}
              </div>
              {selected ? (
                <div className={s.picked}>
                  <div className={s.row}>
                    <strong>{label(selected)}</strong>
                    {reverse >= 0 && (
                      <Button size="sm" onPress={() => pick(reverse)}>
                        <ArrowLeftRight size={14} aria-hidden />
                        Обратно
                      </Button>
                    )}
                    <IconButton label="К общей карте" onPress={() => showOnMap(-1)}>
                      <X size={16} />
                    </IconButton>
                  </div>
                  <p>
                    {num(selected.km, 3)} км · полос — {selected.lanes || "1 (оценка)"} ·{" "}
                    {Number.isFinite(selected.minutes)
                      ? `${num(selected.minutes * 60, 1)} с без нагрузки`
                      : "Проезд закрыт"}
                  </p>
                  {run && report && Number.isFinite(selected.minutes) && (
                    <p>
                      Поток {num(run.flow[index], 2)} авт./ч · доступно{" "}
                      {num((selected.lanes || 1) * report.input.capacity)} авт./ч · проезд за{" "}
                      {num((run.minutes[index] ?? 0) * 60, 1)} с
                    </p>
                  )}
                </div>
              ) : (
                <p className="muted">
                  <MapPinned size={14} aria-hidden /> Точки показывают узлы округов. На карте {num(links.length)}{" "}
                  направлений.
                </p>
              )}
            </div>
            <div className={s.stack}>
              <Editor net={net} selected={selected} plans={plans} update={setPlans} />
              {invalid && (
                <p role="alert" className="notice notice-error">
                  Задайте уникальные названия вариантов.
                </p>
              )}
              {plans.some((p) => !p.changes.length) && (
                <p className="muted">Вариант без изменений совпадёт с исходной сетью.</p>
              )}
            </div>
          </div>
          <div className={s.row}>
            {busy ? (
              <>
                <Button onPress={stop}>Отменить расчёт</Button>
                <span role="status">Распределяем потоки по участкам…</span>
              </>
            ) : (
              <Button variant="primary" isDisabled={!input || invalid} onPress={start}>
                <Calculator size={16} aria-hidden />
                {report ? "Пересчитать" : "Распределить потоки"}
              </Button>
            )}
            {!input && <span className="muted">Заполните спрос, пропускную способность и время затухания.</span>}
            {error && (
              <p role="alert" className="notice notice-error">
                {error}
              </p>
            )}
          </div>
        </div>
      </Section>
      {report && run && (
        <div ref={resultArea} className={s.results}>
          {stale && (
            <p className="notice notice-info">
              Показан предыдущий расчёт. Спрос {num(report.input.trips)} рейсов/ч, доступно {num(report.input.capacity)}{" "}
              авт./ч на полосу.
            </p>
          )}
          <Results
            selected={index}
            net={net}
            run={run}
            plans={report.plans}
            input={report.input}
            result={report.result}
            links={links}
            pick={(i) => {
              showOnMap(i);
              mapArea.current?.scrollIntoView({ block: "start" });
            }}
          />
        </div>
      )}
    </>
  );
}
