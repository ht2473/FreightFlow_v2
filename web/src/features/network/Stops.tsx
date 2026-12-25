import { ArrowDown, ArrowUp, ListOrdered } from "lucide-react";
import { useState } from "react";
import { $api, problemMessage, type Schemas } from "@/shared/api/client";
import { Button, IconButton, TextField } from "@/shared/ui";
import { emptyWindow, exactLimit, optimize, type Stop, type WindowFields } from "./journey";
import { duration, pointLabel } from "./labels";
import s from "./route.module.css";

type Matrix = Schemas["MatrixResult"];

export function Stops({
  points,
  names,
  windows,
  change,
  stops,
  vehicle,
  passes,
  departure,
  reorder,
}: {
  points: [number, number][];
  names: Record<string, string>;
  windows: WindowFields[];
  change: (next: WindowFields[]) => void;
  stops: Stop[] | null;
  vehicle: Schemas["VehicleParams"] | null;
  passes: Schemas["VehiclePass"][];
  departure: string;
  reorder: (order: number[]) => void;
}) {
  const matrix = $api.useMutation("post", "/routing/matrix");
  const [proposal, setProposal] = useState<{
    key: string;
    answer: ReturnType<typeof optimize>;
    blocked: Matrix["blockedSources"];
  } | null>(null);
  const [undo, setUndo] = useState<{ key: string; order: number[] } | null>(null);
  const key = JSON.stringify([points, windows, vehicle, passes, departure]);
  const n = points.length;
  const order = points.map((_, i) => i);
  const match = proposal?.key === key ? proposal : null;
  const solution = match?.answer;
  const configured = windows.slice(1).filter((w) => w.from || w.to || w.service).length;
  function apply(next: number[]) {
    const inverse = order.map((i) => next.indexOf(i));
    setUndo({
      key: JSON.stringify([next.map((i) => points[i]), next.map((i) => windows[i]), vehicle, passes, departure]),
      order: inverse,
    });
    setProposal(null);
    reorder(next);
  }
  function move(i: number, j: number) {
    const next = order.slice();
    next[i] = j;
    next[j] = i;
    apply(next);
  }
  function solve() {
    if (!vehicle || !stops) return;
    setProposal(null);
    const pts = points.map(([lon, lat]) => ({ lon, lat }));
    matrix.mutate(
      { body: { sources: pts, targets: pts, vehicle, passes, depart: departure } },
      {
        onSuccess: (data) => {
          setProposal({ key, answer: optimize(data.rows, stops), blocked: data.blockedSources });
        },
      },
    );
  }
  return (
    <div className={s.block}>
      <details className={s.trips}>
        <summary className="disclosure">Окна доставки и обслуживание{configured > 0 ? ` · ${configured}` : ""}</summary>
        <p className={s.muted}>
          Укажите время начала обслуживания по Москве. Если приехать раньше, машина подождёт. Любую границу можно
          оставить пустой.
        </p>
        {points.slice(1).map((pt, index) => {
          const i = index + 1;
          const label = pointLabel(i, n);
          const w = windows[i] ?? emptyWindow;
          const update = (patch: Partial<WindowFields>) =>
            change(windows.map((row, j) => (j === i ? { ...row, ...patch } : row)));
          return (
            <div className={s.trip} key={label}>
              <div className={s.zoneHead}>
                <b>
                  {label} · {names[String(pt)] ?? pt.map((x) => x.toFixed(5)).join(", ")}
                </b>
                {n >= 4 && i < n - 1 && (
                  <>
                    <IconButton
                      label={`Переместить точку ${label} выше`}
                      isDisabled={i === 1}
                      onPress={() => move(i, i - 1)}
                    >
                      <ArrowUp size={15} />
                    </IconButton>
                    <IconButton
                      label={`Переместить точку ${label} ниже`}
                      isDisabled={i === n - 2}
                      onPress={() => move(i, i + 1)}
                    >
                      <ArrowDown size={15} />
                    </IconButton>
                  </>
                )}
              </div>
              <TextField
                type="datetime-local"
                label={`${label} · не раньше`}
                value={w.from}
                onChange={(from) => update({ from })}
              />
              <TextField
                type="datetime-local"
                label={`${label} · не позже`}
                value={w.to}
                onChange={(to) => update({ to })}
              />
              <TextField
                inputMode="numeric"
                label={`${label} · обслуживание, мин`}
                maxLength={4}
                value={w.service}
                onChange={(service) => update({ service })}
              />
            </div>
          );
        })}
        {configured > 0 && (
          <Button size="sm" onPress={() => change(points.map(() => emptyWindow))}>
            Сбросить окна и время обслуживания
          </Button>
        )}
      </details>
      {n >= 4 && (
        <>
          <Button isDisabled={!vehicle || !stops || matrix.isPending} onPress={solve}>
            <ListOrdered size={16} aria-hidden />
            {matrix.isPending ? "Сравниваем порядок…" : "Оптимизировать порядок"}
          </Button>
          <p className={s.muted}>
            A и B фиксированы. Сравниваем время до конца рейса по матрице проезда, включая ожидание и обслуживание.{" "}
            {n - 2 > exactLimit ? "При таком числе остановок подбор приблизительный." : ""}
          </p>
          {matrix.error && (
            <p role="alert" className="notice notice-error">
              {problemMessage(matrix.error)}
            </p>
          )}
          {match && (
            <div className={s.summary} role="status">
              {match.blocked.length > 0 ? (
                <p>
                  Нет допуска в зону для точек {match.blocked.map((b) => pointLabel(b.index, n)).join(", ")}. Проверьте
                  пропуска.
                </p>
              ) : !solution ? (
                <p>Не удалось подобрать порядок. Проверьте доступность точек и окна доставки.</p>
              ) : solution.before === solution.after ? (
                <p>
                  {solution.exact ? "Текущий порядок оптимален по матрице." : "Более быстрый порядок не найден."} Время
                  рейса {duration(solution.after)}.
                </p>
              ) : (
                <>
                  <b>{solution.order.map((i) => pointLabel(i, n)).join(" → ")}</b>
                  <p>
                    {Number.isFinite(solution.before) ? duration(solution.before) : "Есть опоздание или нет пути"} →{" "}
                    {duration(solution.after)}
                  </p>
                  <Button size="sm" onPress={() => apply(solution.order)}>
                    Применить порядок
                  </Button>
                </>
              )}
            </div>
          )}
          {undo?.key === key && (
            <Button
              size="sm"
              onPress={() => {
                reorder(undo.order);
                setUndo(null);
              }}
            >
              Вернуть прежний порядок
            </Button>
          )}
        </>
      )}
    </div>
  );
}
