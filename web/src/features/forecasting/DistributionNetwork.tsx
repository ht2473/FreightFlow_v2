import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { $api, problemMessage, type Schemas } from "@/shared/api/client";
import { num } from "@/shared/format";
import { usePageState } from "@/shared/pageTrail";
import { dayLabel, useDates, useSnapshot } from "@/shared/registry";
import { Badge, Button, EmptyState, IconButton, Select } from "@/shared/ui";
import { NumberField } from "@/shared/ui/fields";
import { SummaryTable } from "@/shared/ui/SummaryTable";
import { moscowInput, moscowISO } from "../network/journey";
import { PlaceSearch } from "../network/PlaceSearch";
import s from "./forecast.module.css";
import { key, locate, type Site, warehouseCandidates } from "./network";

function Points({
  label,
  limit,
  items,
  change,
  options,
}: {
  label: string;
  limit: number;
  items: Site[];
  change: (list: Site[]) => void;
  options?: Site[];
}) {
  const [duplicate, setDuplicate] = useState(false);
  const add = (point: Site) => {
    const present = items.some((x) => key(x) === key(point));
    setDuplicate(present);
    if (!present) change([...items, point]);
  };
  return (
    <div className={s.panel}>
      <b>
        {label} · {items.length} из {limit}
      </b>
      {items.length < limit && (
        <>
          <PlaceSearch
            label="Найти адрес или объект"
            onSelect={(v) => add({ name: v.title, lon: v.point.lon, lat: v.point.lat })}
          />
          {options && options.length > 0 && (
            <Button
              size="sm"
              isDisabled={options.every((p) => items.some((x) => key(x) === key(p)))}
              onPress={() => {
                setDuplicate(false);
                change([...items, ...options.filter((p) => !items.some((x) => key(x) === key(p)))].slice(0, limit));
              }}
            >
              Дополнить из реестра
            </Button>
          )}
        </>
      )}
      {duplicate && <p role="status">Такая точка уже есть в списке.</p>}
      <ol className={s.points}>
        {items.map((p) => (
          <li key={key(p)}>
            <div className={s.point}>
              <span>{p.name}</span>
              <IconButton
                label={`Убрать ${p.name}`}
                onPress={() => {
                  setDuplicate(false);
                  change(items.filter((x) => x !== p));
                }}
              >
                <X size={15} />
              </IconButton>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

const coordinates = ({ lon, lat }: Site) => ({ lon, lat });
const stamp = () => moscowInput(new Date().toISOString());
const targetName = (point: Site | undefined) => point?.name ?? "Нет пути";

export function Network() {
  const profiles = $api.useQuery("get", "/routing/profiles");
  const dates = useDates();
  const last = dates.data?.at(-1);
  const snapshot = useSnapshot(last);
  const candidates = useMemo(() => warehouseCandidates(snapshot.data ?? []), [snapshot.data]);
  const [sources, setSources] = usePageState<Site[]>("sources", []);
  const [targets, setTargets] = usePageState<Site[]>("targets", []);
  const [profile, setProfile] = usePageState<string | undefined>("profile", undefined);
  const [count, setCount] = usePageState("count", 1);
  const [goal, setGoal] = usePageState<number | null>("goal", 60);
  const [delay, setDelay] = usePageState<number | null>("delay", 20);
  const [departure, setDeparture] = usePageState("departure", stamp);
  const matrix = $api.useMutation("post", "/routing/matrix");
  const [saved, setSaved] = useState<{ id: string; result: Schemas["MatrixResult"] }>();
  const truck = profiles.data?.find((x) => x.code === profile) ?? profiles.data?.[0];
  const depart = moscowISO(departure);
  const signature = JSON.stringify({ sources, targets, truck, depart });
  const result = saved?.id === signature ? saved.result : undefined;
  const k = Math.min(count, Math.max(1, sources.length));
  const solutions = useMemo(
    () => (result && goal ? locate(result.rows, k, targets.length, goal) : undefined),
    [result, k, targets.length, goal],
  );
  const best = solutions?.best;
  const sites = (chosen: number[]) => chosen.map((x) => sources[x]?.name).join(" · ");
  function calculate() {
    if (!truck || !depart) return;
    const { grossT, payloadT, axleLoadT, heightM, widthM, lengthM, ecoClass, hazmat } = truck;
    setSaved(undefined);
    matrix.mutate(
      {
        body: {
          sources: sources.map(coordinates),
          targets: targets.map(coordinates),
          vehicle: { grossT, payloadT, axleLoadT, heightM, widthM, lengthM, ecoClass, hazmat },
          depart,
        },
      },
      { onSuccess: (data) => setSaved({ id: signature, result: data }) },
    );
  }
  return (
    <div className={s.stack}>
      <h2>Выбор складов для доставки</h2>
      <p className={s.note}>
        Задайте возможные площадки и адреса получателей. Рассчитаем время от каждого склада на выбранную дату с учётом
        профиля грузовика и зон без пропусков. Все получатели равнозначны. Варианты сравниваются сначала по доступности
        адресов, затем по числу доставок в срок и суммарному времени в пути. Вместимость и стоимость помещений не
        учитываются.
      </p>
      {last && candidates.length > 0 && (
        <p className={s.note}>
          Подбор из реестра на {dayLabel(last)} — до десяти крупнейших складов с известной площадью этажей, по одному на
          район. Свободные площади нужно проверить у владельцев.
        </p>
      )}
      {(snapshot.isError || dates.isError) && <p role="status">Реестр недоступен. Добавьте площадки через поиск.</p>}
      <div className={s.layout}>
        <Points label="Площадки" items={sources} limit={10} change={setSources} options={candidates} />
        <Points label="Получатели" items={targets} limit={30} change={setTargets} />
      </div>
      <div className={s.controls}>
        <Select
          label="Автомобиль"
          value={truck?.code ?? null}
          options={(profiles.data ?? []).map((t) => ({ id: t.code, label: t.name }))}
          onChange={setProfile}
        />
        <label className="field">
          <span className="label">Выезд, МСК</span>
          <input
            type="datetime-local"
            value={departure}
            onChange={(e) => setDeparture(e.target.value)}
            className="input"
          />
        </label>
        <Button
          variant="primary"
          isDisabled={!sources.length || !targets.length || !truck || !depart || matrix.isPending}
          onPress={calculate}
        >
          {matrix.isPending ? "Строим матрицу…" : "Рассчитать время"}
        </Button>
      </div>
      {profiles.isError && <p role="alert">{problemMessage(profiles.error)}</p>}
      {matrix.isError && (
        <p role="alert" className="notice notice-error">
          {problemMessage(matrix.error)}
        </p>
      )}
      {result && (
        <>
          <div className={s.controls}>
            <Select
              label="Оставить складов"
              value={String(k)}
              options={sources.map((_, i) => ({ id: String(i + 1), label: String(i + 1) }))}
              onChange={(x) => setCount(Number(x))}
            />
            <NumberField
              label="Предел поездки, мин"
              minValue={1}
              maxValue={1440}
              step={1}
              value={goal}
              onChange={setGoal}
            />
            <NumberField
              label="Рост времени в пути, %"
              minValue={0}
              maxValue={500}
              step={1}
              value={delay}
              onChange={setDelay}
            />
          </div>
          <p className={s.note}>
            Время рассчитано по загруженному дорожному графу без учёта текущих пробок. Заданный рост времени — условие
            сценария, а не наблюдение. Изменение срока и числа складов пересчитывает вариант на той же матрице.
          </p>
          {(result.blockedSources.length > 0 || result.blockedTargets.length > 0) && (
            <p role="status">
              <Badge tone="warn">Ограничения въезда</Badge> Проверьте зоны и наличие пропусков.
            </p>
          )}
          {!goal || delay === null ? (
            <p role="status">Укажите предел поездки и рост времени.</p>
          ) : !best ? (
            <EmptyState title="Нет доступных направлений">
              Измените профиль автомобиля, время выезда или точки.
            </EmptyState>
          ) : (
            <>
              <div className={s.panel}>
                <strong>Предпочтительный вариант · {sites(best.chosen)}</strong>
                <p>
                  Проверено сочетаний — {solutions.results.length}. Нет пути к {best.unreachable} из {targets.length}{" "}
                  адресов.
                </p>
              </div>
              <div className={s.cards}>
                <div>
                  Среднее по доступным<strong>{num(best.mean === null ? null : best.mean / 60, 1)} мин</strong>
                </div>
                <div>
                  В пределах {goal} мин
                  <strong>
                    {best.reachable - best.late} из {targets.length}
                  </strong>
                </div>
                <div>
                  При росте на {num(delay)} %
                  <strong>
                    {best.stops.filter((x) => x.primary && x.primary.seconds * (1 + delay / 100) <= goal * 60).length}{" "}
                    из {targets.length}
                  </strong>
                </div>
              </div>
              <SummaryTable
                label="Устойчивость доставки"
                rows={best.stops}
                rowKey={(x) => String(x.target)}
                columns={[
                  { title: "Получатель", value: (x) => targetName(targets[x.target]) },
                  { title: "Склад", value: (x) => (x.primary ? targetName(sources[x.primary.s]) : "Нет пути") },
                  {
                    title: "В пути, мин",
                    numeric: true,
                    digits: 1,
                    value: (x) => (x.primary ? x.primary.seconds / 60 : null),
                  },
                  {
                    title: "Сценарий, мин",
                    numeric: true,
                    digits: 1,
                    value: (x) => (x.primary ? (x.primary.seconds * (1 + delay / 100)) / 60 : null),
                  },
                  {
                    title: "Риск",
                    value: (x) =>
                      !x.primary
                        ? "Нет пути"
                        : x.primary.seconds > goal * 60
                          ? "Вне срока"
                          : x.primary.seconds * (1 + delay / 100) > goal * 60
                            ? "Возможна задержка"
                            : !x.backup
                              ? "Нет резерва"
                              : "Есть резерв",
                  },
                  { title: "Резерв", value: (x) => (x.backup ? targetName(sources[x.backup.s]) : null) },
                ]}
              />
              <h3>Если склад недоступен</h3>
              <p className={s.note}>
                По очереди исключаем каждый выбранный склад. Получателей переводим на ближайший оставшийся. В
                дополнительное время входят только поездки с найденной заменой.
              </p>
              <SummaryTable
                label="Последствия закрытия"
                rows={solutions.outages}
                rowKey={(x) => String(x.s)}
                columns={[
                  { title: "Закрытый склад", value: (x) => targetName(sources[x.s]) },
                  { title: "Получателей", numeric: true, value: (x) => x.covered },
                  { title: "Останутся без доставки", numeric: true, value: (x) => x.lost },
                  { title: "Дополнительно вне срока или без пути", numeric: true, value: (x) => x.outside },
                  { title: "Доп. время, мин", numeric: true, digits: 1, value: (x) => x.delay / 60 },
                ]}
              />
              {solutions.results.length > 1 && (
                <details>
                  <summary className="disclosure learn">
                    Лучшие сочетания складов
                    <span className="disclosure-state" aria-hidden="true" />
                  </summary>
                  <SummaryTable
                    label="Сочетания складов"
                    rows={solutions.results.slice(0, 10)}
                    rowKey={(x) => x.chosen.join(",")}
                    columns={[
                      { title: "Состав", value: (x) => sites(x.chosen) },
                      { title: "Нет пути", numeric: true, value: (x) => x.unreachable },
                      { title: "Опоздают", numeric: true, value: (x) => x.late },
                      {
                        title: "Среднее время, мин",
                        numeric: true,
                        digits: 1,
                        value: (x) => (x.mean === null ? null : x.mean / 60),
                      },
                    ]}
                  />
                </details>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
