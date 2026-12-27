import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { num } from "@/shared/format";
import { Button, IconButton, Select, TextField } from "@/shared/ui";
import { NumberField } from "@/shared/ui/fields";
import { type Change, distance, type Link, type Network, type Plan } from "./model";
import s from "./modeling.module.css";
import { label } from "./Results";

function description(change: Change, net: Network) {
  if (change.kind === "road")
    return `Новая дорога · ${net.zones[change.from]?.name} ↔ ${net.zones[change.to]?.name}, ${num(change.km, 2)} км, ${num(change.speed)} км/ч, полос в сторону — ${change.lanes}`;
  const link = net.links.find((l) => l.id === change.id);
  if (!link) return "Участок недоступен";
  return change.kind === "ban"
    ? `Запрет · ${label(link)}`
    : `Развязка · ${label(link)}, полос — ${change.lanes}, ${num(change.minutes * 60, 1)} с`;
}
function RoadEditor({ net, append }: { net: Network; append: (change: Change) => void }) {
  const options = net.zones.map((z, i) => ({ id: String(i), label: z.name }));
  const [from, setFrom] = useState("0"),
    [to, setTo] = useState("1");
  const [km, setKm] = useState<number | null>(null),
    [speed, setSpeed] = useState<number | null>(null),
    [lanes, setLanes] = useState<number | null>(1);
  const a = net.zones[Number(from)],
    b = net.zones[Number(to)];
  const min = a && b ? distance(a.point, b.point) : 0;
  const valid = a && b && a !== b && km && km >= min && speed && lanes;
  return (
    <div className={s.stack}>
      <div className={s.fields}>
        <Select label="Начало" options={options} value={from} onChange={setFrom} />
        <Select label="Конец" options={options} value={to} onChange={setTo} />
        <NumberField label="Длина" unit="км" value={km} minValue={0.1} maxValue={200} step={0.1} onChange={setKm} />
        <NumberField label="Скорость" unit="км/ч" value={speed} minValue={1} maxValue={90} onChange={setSpeed} />
        <NumberField label="Полос в сторону" value={lanes} minValue={1} maxValue={10} onChange={setLanes} />
      </div>
      <p className="muted">
        {a === b
          ? "Выберите два разных округа."
          : `Между узлами по прямой ${num(min, 2)} км. Проектная длина должна быть не меньше ${num(Math.ceil(min * 10) / 10, 1)} км.`}
      </p>
      <Button
        isDisabled={!valid}
        onPress={() => {
          if (valid && km && speed && lanes)
            append({ kind: "road", from: Number(from), to: Number(to), km, speed, lanes });
        }}
      >
        Добавить дорогу
      </Button>
    </div>
  );
}
function JunctionEditor({ link, append }: { link: Link; append: (change: Change) => void }) {
  const [lanes, setLanes] = useState<number | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  return (
    <div className={s.stack}>
      <div className={s.fields}>
        <NumberField label="Полос после изменения" value={lanes} minValue={1} maxValue={12} onChange={setLanes} />
        <NumberField
          label="Время проезда"
          unit="с"
          value={seconds}
          minValue={0.1}
          maxValue={7200}
          step={0.1}
          onChange={setSeconds}
        />
      </div>
      {seconds && (link.km * 3600) / seconds > 90 ? (
        <p role="alert" className="notice notice-error">
          Скорость превышает 90 км/ч. Увеличьте время проезда.
        </p>
      ) : null}
      <Button
        isDisabled={!lanes || !seconds || (link.km * 3600) / seconds > 90}
        onPress={() => {
          if (lanes && seconds) append({ kind: "junction", id: link.id, lanes, minutes: seconds / 60 });
        }}
      >
        Применить к участку
      </Button>
    </div>
  );
}

export function Editor({
  net,
  selected,
  plans,
  update,
}: {
  net: Network;
  selected: Link | undefined;
  plans: Plan[];
  update: (p: Plan[]) => void;
}) {
  const [index, setIndex] = useState(0);
  const [kind, setKind] = useState("ban");
  const plan = plans[index];
  function replace(next: Plan) {
    update(plans.map((p, i) => (i === index ? next : p)));
  }
  function append(change: Change) {
    if (!plan) return;
    const rest = plan.changes.filter((c) =>
      change.kind === "road"
        ? c.kind !== "road" ||
          !((c.from === change.from && c.to === change.to) || (c.to === change.from && c.from === change.to))
        : c.kind === "road" || c.id !== change.id,
    );
    replace({ ...plan, changes: [...rest, change] });
  }
  return (
    <div className={s.stack}>
      <div className={s.row}>
        <strong>Проектные варианты</strong>
        <Button
          size="sm"
          isDisabled={plans.length >= 3}
          onPress={() => {
            const name = [1, 2, 3, 4].map((n) => `Вариант ${n}`).find((v) => !plans.some((p) => p.name === v));
            if (name) {
              update([...plans, { name, changes: [] }]);
              setIndex(plans.length);
            }
          }}
        >
          <Plus size={15} aria-hidden />
          Новый вариант
        </Button>
      </div>
      {!plan ? (
        <p className="muted">Сравните до трёх проектов с исходной сетью. Спрос остаётся тем же.</p>
      ) : (
        <>
          <div className={s.row}>
            <Select
              label="Редактировать"
              options={plans.map((p, i) => ({ id: String(i), label: p.name || `№ ${i + 1}` }))}
              value={String(index)}
              onChange={(v) => setIndex(Number(v))}
            />
            <IconButton
              label="Удалить вариант"
              onPress={() => {
                update(plans.filter((_, i) => i !== index));
                setIndex(0);
              }}
            >
              <Trash2 size={16} />
            </IconButton>
          </div>
          <TextField
            label="Название варианта"
            value={plan.name}
            maxLength={45}
            onChange={(name) => replace({ ...plan, name })}
          />
          <Select
            label="Изменение"
            value={kind}
            onChange={setKind}
            options={[
              { id: "ban", label: "Запрет проезда" },
              { id: "junction", label: "Изменить развязку" },
              { id: "road", label: "Новая дорога" },
            ]}
          />
          {kind === "road" ? (
            <RoadEditor net={net} append={append} />
          ) : !selected?.id ? (
            <p className="muted">Выберите участок на карте или в списке нагрузки.</p>
          ) : (
            <>
              <p className="muted">
                {label(selected)}. Изменение действует в одном направлении. При повторном выборе заменяет предыдущее.
              </p>
              {kind === "ban" ? (
                <Button onPress={() => append({ kind: "ban", id: selected.id })}>Закрыть направление</Button>
              ) : (
                <JunctionEditor key={selected.id} link={selected} append={append} />
              )}
            </>
          )}
          <div className={s.changes}>
            {plan.changes.map((c, i) => (
              <div key={c.kind === "road" ? `road-${c.from}-${c.to}` : c.id}>
                <span>{description(c, net)}</span>
                <IconButton
                  label={`Убрать изменение ${i + 1}`}
                  onPress={() => replace({ ...plan, changes: plan.changes.filter((_, j) => i !== j) })}
                >
                  <Trash2 size={15} />
                </IconButton>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
