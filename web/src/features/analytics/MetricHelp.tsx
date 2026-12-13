import { Link } from "@tanstack/react-router";
import { CircleHelp } from "lucide-react";
import { dateTime } from "@/shared/format";
import { IconButton } from "@/shared/ui";
import { MethodPopover } from "@/shared/ui/overlays";
import s from "./analytics.module.css";
import type { MetricDef } from "./metrics";

/** Текст методики: `код` — моноширинным, остальное — как есть. */
export function MethodText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`)/).map((part, i) =>
        part.startsWith("`") ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: части одного неизменного текста
          <code key={i}>{part.slice(1, -1)}</code>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Подсказка «?» у показателя: формула, методика, время расчёта, ссылка на страницу методик. */
export function MetricHelp({ def }: { def: MetricDef | undefined }) {
  if (!def) {
    return null;
  }
  return (
    <MethodPopover
      title={def.title}
      trigger={
        <IconButton label={`Методика: ${def.title}`}>
          <CircleHelp size={17} aria-hidden />
        </IconButton>
      }
    >
      <p className={s.formula}>{def.formula}</p>
      <p>
        <MethodText text={def.method} />
      </p>
      <p className={s.note}>
        {def.computedAt ? `Рассчитано ${dateTime(def.computedAt)}` : "Ещё не рассчитано"} · версия {def.version}
      </p>
      <Link to="/analytics/methods" hash={def.code}>
        Все методики
      </Link>
    </MethodPopover>
  );
}
