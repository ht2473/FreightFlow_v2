import { MapPin, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { num } from "@/shared/format";
import { Badge, Button, Select } from "@/shared/ui";
import type { Assumptions, Network, Run } from "./model";
import s from "./modeling.module.css";
import type { StressReply } from "./resilience";

type Props = {
  net: Network;
  input: Assumptions;
  od: Float64Array;
  run: Run;
  selected: number;
  pick: (i: number) => void;
};

export function Resilience({ net, input, od, run, selected, pick }: Props) {
  const [both, setBoth] = useState(true);
  const [limit, setLimit] = useState(60);
  const [result, setResult] = useState<StressReply>();
  const [busy, setBusy] = useState(false);
  const worker = useRef<Worker | null>(null);
  useEffect(
    () => () => {
      worker.current?.terminate();
    },
    [],
  );
  const current = net.links[selected];
  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    setBusy(false);
  };
  function calculate(index: number) {
    setResult(undefined);
    const fail = () => {
      stop();
      setResult({ error: "Расчёт прерван. Повторите попытку." });
    };
    try {
      const w = new Worker(new URL("./resilience.worker.ts", import.meta.url), { type: "module" });
      worker.current = w;
      w.onmessage = ({ data }: MessageEvent<StressReply>) => {
        stop();
        setResult(data);
      };
      w.onerror = fail;
      setBusy(true);
      w.postMessage({ net, input, od, run, selected: index, both, limit });
    } catch {
      fail();
    }
  }
  return (
    <div className={s.stack}>
      <strong>Что произойдёт при перекрытии участка?</strong>
      <p className="muted">
        Проверьте выбранное на карте направление или пять направлений с наибольшим потоком. Каждое перекрытие
        моделируется отдельно для варианта «{run.name}», спрос остаётся прежним.
      </p>
      <div className={s.fields}>
        <Select
          label="Перекрыть"
          isDisabled={busy}
          options={[
            { id: "both", label: "Оба направления участка" },
            { id: "one", label: "Одно направление" },
          ]}
          value={both ? "both" : "one"}
          onChange={(v) => {
            setBoth(v === "both");
            setResult(undefined);
          }}
        />
        <Select
          label="Целевое время в пути"
          isDisabled={busy}
          options={[15, 30, 45, 60, 90, 120].map((v) => ({ id: String(v), label: `${v} мин` }))}
          value={String(limit)}
          onChange={(v) => {
            setLimit(Number(v));
            setResult(undefined);
          }}
        />
      </div>
      <div className={s.row}>
        <Button variant="primary" isDisabled={busy} onPress={() => calculate(-1)}>
          <ShieldCheck size={16} />
          Проверить пять направлений
        </Button>
        {current?.id && Number.isFinite(current.minutes) ? (
          <Button isDisabled={busy} onPress={() => calculate(selected)}>
            Проверить № {Math.abs(current.id) - 1} {current.id > 0 ? "→" : "←"}
          </Button>
        ) : (
          <span className="muted">Чтобы проверить другой участок, выберите открытое направление на карте.</span>
        )}
        {busy && <Button onPress={stop}>Остановить</Button>}
      </div>
      {busy && <p role="status">Перенаправляем потоки и пересчитываем время в пути…</p>}
      {result && "error" in result && (
        <p role="alert" className="notice notice-error">
          {result.error}
        </p>
      )}
      {result && "rows" in result && (
        <>
          {!result.rows.length && <p role="status">Нет открытых участков с движением. Проверьте выбранную сеть.</p>}
          {result.rows.map((r) => {
            const l = net.links[r.index];
            if (!l) return null;
            const percent = (n: number) => (r.demand > 0 ? `${num((n / r.demand) * 100, 1)} %` : "—");
            return (
              <article className={s.impact} key={l.id}>
                <div className={s.row}>
                  <strong>
                    {l.name || "Участок"} · № {Math.abs(l.id) - 1} {both ? "↔" : l.id > 0 ? "→" : "←"}
                  </strong>
                  <Badge tone={r.lost ? "warn" : "ok"}>
                    {r.lost ? `Без пути · ${num(r.lost, 2)} рейса/ч` : "Связность сохранена"}
                  </Badge>
                  <Button size="sm" onPress={() => pick(r.index)}>
                    <MapPin size={14} />
                    На карте
                  </Button>
                </div>
                <div className={s.fields}>
                  <div>
                    <p className="muted">В пределах {limit} мин</p>
                    <b>
                      {percent(r.before)} → {percent(r.after)}
                    </b>
                  </div>
                  <div>
                    <p className="muted">Изменение времени</p>
                    <b>{num(r.delay, 2)} авт.·ч</b>
                  </div>
                  <div>
                    <p className="muted">Изменение пробега</p>
                    <b>{num(r.km, 1)} км</b>
                  </div>
                  <div>
                    <p className="muted">Изменение числа узких мест</p>
                    <b>
                      {r.overload > 0 ? "+" : ""}
                      {r.overload}
                    </b>
                  </div>
                </div>
                {!!r.worst.length && (
                  <details>
                    <summary className="disclosure learn">
                      Наиболее затронутые пары округов
                      <span className="disclosure-state" />
                    </summary>
                    {r.worst.map((w) => (
                      <p key={w.index}>
                        {net.zones[Math.floor(w.index / net.zones.length)]?.name} →{" "}
                        {net.zones[w.index % net.zones.length]?.name} · {num(w.trips, 2)} рейса/ч ·{" "}
                        {w.lost ? "путь потерян" : `+${num(w.minutes, 2)} мин`}
                      </p>
                    ))}
                  </details>
                )}
              </article>
            );
          })}
          <p className="muted">
            Доля в пределах {limit} минут рассчитана от спроса с путём до перекрытия. Учитывается среднее время пары
            округов. Время и пробег сравниваются только для рейсов, доступных в обоих состояниях. Сначала показаны
            наибольшие потери связности, затем задержки. За пределами модельных коридоров могут быть другие пути.
          </p>
        </>
      )}
    </div>
  );
}
