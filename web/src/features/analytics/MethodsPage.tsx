import { useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowUp, ChevronDown, Link2 } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { Guard } from "@/app/Guard";
import { $api, problemMessage } from "@/shared/api/client";
import { dateTime } from "@/shared/format";
import { usePageState } from "@/shared/pageTrail";
import { Button, EmptyState, PageHeader, Section, Select, Skeleton, TextField } from "@/shared/ui";
import { ReturnLink } from "@/shared/ui/ReturnLink";
import { toast } from "@/shared/ui/toast";
import s from "./analytics.module.css";
import { MethodText } from "./MetricHelp";
import { levelTitles, useMetrics } from "./metrics";

export function MethodsPage() {
  return (
    <Guard permission="analytics.view">
      <Methods />
    </Guard>
  );
}

const normalization =
  "Составляющие приводятся к общей шкале по минимуму и максимуму или по z-оценке с ограничением до ±3σ. Итог — взвешенное среднее × 100. Для проверки чувствительности вес каждой составляющей меняется на ±20 %. Ранги сравниваются по корреляции Спирмена.";
const normalize = (value: string) => value.toLowerCase().replaceAll("ё", "е").replaceAll("–", "-");

function Methods() {
  const metrics = useMetrics();
  const indexes = $api.useQuery("get", "/indexes", {}, { staleTime: 60_000 });
  const id = useLocation({ select: (l) => l.hash });
  const navigate = useNavigate({ from: "/analytics/methods" });
  const [text, setText] = usePageState("text", "");
  const [group, setGroup] = usePageState("group", "all");
  const controls = useRef<HTMLDivElement>(null);
  const pending = metrics.isPending || indexes.isPending;
  const words = normalize(text).trim().split(/\s+/);
  const matches = (values: string[]) => {
    const data = normalize(values.join(" "));
    return words.every((w) => data.includes(w));
  };
  const ixList = (indexes.data ?? []).filter(
    (ix) =>
      group !== "metrics" &&
      matches([
        ix.code,
        ix.title,
        ix.method,
        normalization,
        ...ix.levels.flatMap((l) => [levelTitles[l.level], ...l.components.map((c) => c.title)]),
      ]),
  );
  const metricList = (metrics.data ?? []).filter(
    (m) =>
      group !== "indexes" &&
      matches([
        m.code,
        m.title,
        m.unit,
        m.formula,
        m.method,
        ...m.levels.map((l) => levelTitles[l]),
        ...m.domains,
        ...m.dependsOn,
      ]),
  );
  const count = ixList.length + metricList.length;
  const total = (indexes.data?.length ?? 0) + (metrics.data?.length ?? 0);
  const select = (code: string) =>
    void navigate({ hash: code, replace: true, resetScroll: false, hashScrollIntoView: false });
  const reset = () => {
    setText("");
    setGroup("all");
    if (id) select("");
  };
  const search = () => {
    controls.current?.scrollIntoView({ block: "start" });
    controls.current?.querySelector("input")?.focus({ preventScroll: true });
  };
  // Обе группы загружаются асинхронно. Переходим к записи только после окончательной раскладки.
  useEffect(() => {
    if (!id || pending) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (target && controls.current?.parentElement?.contains(target)) {
        target.scrollIntoView({ block: "start" });
        target.querySelector("button")?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [id, pending]);
  function entry(code: string, title: string, content: ReactNode) {
    const open = code === id;
    return (
      <article className={s.entry} key={code} id={code}>
        <h3>
          <button type="button" className={s.summary} aria-expanded={open} onClick={() => select(open ? "" : code)}>
            <span>
              {title}
              <span className={s.code}>{code}</span>
            </span>
            <ChevronDown size={18} aria-hidden />
          </button>
        </h3>
        {open && (
          <div className={s.detail}>
            {content}
            <div className={s.actions}>
              <Button size="sm" onPress={search}>
                <ArrowUp size={14} aria-hidden />К поиску
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onPress={async () => {
                  try {
                    await navigator.clipboard.writeText(window.location.href);
                    toast.success("Ссылка скопирована");
                  } catch {
                    toast.error("Скопируйте ссылку из адресной строки браузера");
                  }
                }}
              >
                <Link2 size={14} aria-hidden />
                Скопировать ссылку
              </Button>
            </div>
          </div>
        )}
      </article>
    );
  }
  return (
    <>
      <PageHeader
        illustration="formula"
        title="Методики показателей"
        subtitle="Формулы и ограничения показателей"
        actions={
          <ReturnLink to="/analytics">
            <ArrowLeft size={14} aria-hidden />К аналитике
          </ReturnLink>
        }
      />
      <div ref={controls} className={s.methodSearch}>
        <TextField
          type="search"
          label="Поиск по методикам"
          placeholder="Название, код, формула или текст"
          value={text}
          onChange={(v) => {
            if (id) select("");
            setText(v);
          }}
        />
        <Select
          label="Раздел"
          value={group}
          onChange={(v) => {
            if (id) select("");
            setGroup(v);
          }}
          options={[
            { id: "all", label: "Все разделы" },
            { id: "indexes", label: "Сводные индексы" },
            { id: "metrics", label: "Показатели" },
          ]}
        />
        <span className={s.muted} role="status">
          {pending ? "Загрузка…" : `Найдено ${count} из ${total}`}
        </span>
        {(text || group !== "all") && (
          <Button size="sm" onPress={reset}>
            Сбросить
          </Button>
        )}
      </div>
      {(metrics.error || indexes.error) && (
        <p role="alert" className="notice notice-error">
          {problemMessage(metrics.error ?? indexes.error)}
        </p>
      )}
      {pending ? (
        <Skeleton height={180} />
      ) : (
        <>
          {id && ![...ixList, ...metricList].some((x) => x.code === id) && (
            <p role="status" className={s.note}>
              Методика по ссылке не найдена. Попробуйте поиск по названию.
            </p>
          )}
          {count === 0 && !metrics.error && !indexes.error && (
            <EmptyState illustration="handbook" title="Методики не найдены">
              Проверьте запрос или сбросьте фильтры.
            </EmptyState>
          )}
          {ixList.length > 0 && (
            <Section title={`Сводные индексы (${ixList.length})`}>
              {ixList.map((ix) =>
                entry(
                  ix.code,
                  ix.title,
                  <>
                    <p className={s.method}>{ix.method}</p>
                    {ix.levels.map((l) => (
                      <div key={l.level}>
                        <b>{levelTitles[l.level]}</b>
                        <ul>
                          {l.components.map((c) => (
                            <li key={c.title}>
                              {c.title} ({c.direction > 0 ? "+" : "−"}, вес {c.defaultWeight})
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                    <p className={s.note}>{normalization}</p>
                  </>,
                ),
              )}
            </Section>
          )}
          {metricList.length > 0 && (
            <Section title={`Показатели (${metricList.length})`}>
              {metricList.map((m) =>
                entry(
                  m.code,
                  m.unit ? `${m.title}, ${m.unit}` : m.title,
                  <>
                    <p className={s.formula}>{m.formula}</p>
                    <p className={s.method}>
                      <MethodText text={m.method} />
                    </p>
                    <p className={s.note}>
                      Уровни — {m.levels.map((l) => levelTitles[l]).join(", ")}.{" "}
                      {m.domains.length + m.dependsOn.length > 0 && (
                        <>Входные данные — {[...m.domains, ...m.dependsOn].join(", ")}. </>
                      )}
                      Версия {m.version}.{" "}
                      {m.computedAt ? `Рассчитано ${dateTime(m.computedAt)}, значений ${m.rows}.` : ""}
                    </p>
                  </>,
                ),
              )}
            </Section>
          )}
        </>
      )}
    </>
  );
}
