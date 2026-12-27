import { ArrowUpRight, Clock3 } from "lucide-react";
import { num } from "@/shared/format";
import { Button } from "@/shared/ui";
import { CopyValue } from "@/shared/ui/CopyValue";
import { cargo, clock, displayDate } from "./dispatch";
import s from "./fleet.module.css";
import type { Summary } from "./shift";

export type Destination = ["orders", keyof Summary["orders"]] | ["trips", keyof Summary["trips"]] | ["vehicles", "all"];

export function Brief({
  summary,
  day,
  asOf,
  go,
  fleet,
}: {
  summary: Summary;
  day: string;
  asOf: string;
  go: (...to: Destination) => void;
  fleet: number;
}) {
  const { active, completed, trips, orders, available } = summary;
  const load = cargo(active);
  const title = `Сводка за ${displayDate(day)}`;
  const at = `Данные на ${clock(asOf, day)} МСК`;
  const cards: { label: string; value: string; to: Destination }[] = [
    { label: "В парке", value: num(fleet), to: ["vehicles", "all"] },
    { label: "Без машины", value: num(orders.free.length), to: ["orders", "free"] },
    { label: "До выезда", value: num(trips.planned.length), to: ["trips", "planned"] },
    { label: "В пути", value: num(trips.started.length), to: ["trips", "started"] },
    { label: "Просрочено", value: num(orders.late.length), to: ["orders", "late"] },
    { label: "Доставлено", value: `${completed.length} из ${active.length}`, to: ["orders", "done"] },
  ];
  const stats = `Машин без назначения в смене — ${available.length}. Груз по всем действующим заказам — ${num(load.kg)} кг, ${num(load.liters / 1000, 3)} м³.`;
  const links: { label: string; count: number; to: Destination }[] = [
    { label: "Срок в ближайший час", count: orders.soon.length, to: ["orders", "soon"] },
    { label: "Доставлены с опозданием", count: orders.delayed.length, to: ["orders", "delayed"] },
    { label: "Отменены", count: orders.canceled.length, to: ["orders", "canceled"] },
    { label: "Рейсы завершены", count: trips.finished.length, to: ["trips", "finished"] },
  ];
  const copy = [
    title,
    at,
    ...cards.map((c) => `${c.label} — ${c.value}`),
    ...links.map((l) => `${l.label} — ${l.count}`),
    stats,
  ].join("\n");
  return (
    <div className={s.stack}>
      <div className={s.row}>
        <h3>{title}</h3>
        <span className={s.hint}>{at}</span>
        <CopyValue label="Скопировать сводку смены" value={copy} />
      </div>
      <div className={s.tiles}>
        {cards.map(({ label, value, to }) => (
          <button
            type="button"
            className={s.stat}
            key={label}
            onClick={() => go(...to)}
            data-warning={label === "Просрочено" && orders.late.length > 0}
          >
            <span>
              {label}
              <ArrowUpRight size={14} aria-hidden />
            </span>
            <strong>{value}</strong>
          </button>
        ))}
      </div>
      <div className={s.row}>
        {links
          .filter((l) => l.count > 0)
          .map(({ label, count, to }) => (
            <Button size="sm" key={label} onPress={() => go(...to)}>
              {label === "Срок в ближайший час" && <Clock3 size={15} aria-hidden />}
              {label} · {count}
            </Button>
          ))}
      </div>
      <p className={s.hint}>
        {stats} Срок сравнивается с прибытием водителя. Без отметки о прибытии учитывается время доставки.
      </p>
    </div>
  );
}
