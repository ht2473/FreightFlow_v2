import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import type { Feature, FeatureCollection } from "geojson";
import { ArrowLeft, Copy, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Guard } from "@/app/Guard";
import { $api, problemMessage, type Schemas } from "@/shared/api/client";
import { dateTime, num, plural } from "@/shared/format";
import { graphWarning } from "@/shared/graphAge";
import { usePageState } from "@/shared/pageTrail";
import { Badge, Button, Modal, Skeleton } from "@/shared/ui";
import { MapPanel } from "@/shared/ui/MapPanel";
import { RowsToggle } from "@/shared/ui/RowsToggle";
import { SaveMaterial } from "@/shared/ui/SaveMaterial";
import { Panorama } from "@/shared/ui/Scene";
import { zoneName } from "../network/labels";
import {
  areaChange,
  deltaText,
  isActive,
  minutesText,
  type Scenario,
  scenarioPassport,
  statusTitle,
  statusTone,
  type TargetKind,
  targetTitle,
} from "./labels";
import { facilityFeatures, pointFeature, resultOverlay } from "./layers";
import { coordsOf, extentOf, MainMap, usePalette, useScenarioStyle } from "./ScenarioMap";
import s from "./scenario.module.css";
import { useScenarioEvents } from "./useScenarioEvents";

/** Слои каталога под результатом: кольца зон. */
const context = new Set(["rings"]);
/** Объектов в таблице изменений. */
const tableRows = 50;

export function ScenarioResultPage() {
  return (
    <Guard permission="scenarios.manage">
      <ScenarioResult />
    </Guard>
  );
}

function ScenarioResult() {
  useScenarioEvents();
  const { scenarioId } = useParams({ from: "/scenarios/$scenarioId" });
  const path = { params: { path: { scenarioId } } };
  const q = $api.useQuery("get", "/scenarios/{scenarioId}", path, {
    gcTime: 0,
    refetchInterval: (q) =>
      q.state.data?.shared ? 60000 : q.state.data && isActive(q.state.data.status) ? 3000 : false,
  });
  const sc = q.data;
  const done = sc?.status === "done";
  const [target, setTarget] = usePageState<TargetKind | null>("target", null);
  const kind = target ?? sc?.params.targets[0] ?? "mkad";
  const facilities = $api.useQuery(
    "get",
    "/scenarios/{scenarioId}/facilities",
    { params: { path: { scenarioId }, query: { target: kind, limit: 5000 } } },
    { enabled: done },
  );
  const districts = $api.useQuery(
    "get",
    "/scenarios/{scenarioId}/districts",
    { params: { path: { scenarioId }, query: { target: kind } } },
    { enabled: done },
  );
  const isochrones = $api.useQuery("get", "/scenarios/{scenarioId}/isochrones", path, { enabled: done });
  const closures = $api.useQuery("get", "/scenarios/{scenarioId}/closures", path, { enabled: !!sc });
  const [showBase, setShowBase] = usePageState("showBase", false);
  const base = done && showBase;
  const palette = usePalette();
  const coverage = !!sc?.summary?.coverage?.length;
  const isoFC = useMemo(() => {
    const geo = isochrones.data as FeatureCollection | undefined;
    // У новой площадки есть изохрона на базовом графе, но до открытия она не обслуживает территорию.
    if (!geo || !coverage) return geo;
    return {
      ...geo,
      features: geo.features.filter((f) => f.properties?.variant !== "base" || f.properties?.origin !== "new"),
    };
  }, [isochrones.data, coverage]);
  const closureFC = closures.data as FeatureCollection | undefined;
  const origins = useMemo(() => {
    const out: Feature[] = [];
    const nf = sc?.params.newFacility;
    if (nf) {
      out.push(pointFeature(nf.lon, nf.lat, { kind: "new" }));
    }
    return out;
  }, [sc?.params.newFacility]);
  const facFeatures = useMemo(() => facilityFeatures(facilities.data ?? []), [facilities.data]);
  const scenarioStyle = useScenarioStyle(
    context,
    useMemo(
      () => resultOverlay("scenario", isoFC, closureFC, facFeatures, origins, palette),
      [isoFC, closureFC, facFeatures, origins, palette],
    ),
  );
  const baseStyle = useScenarioStyle(
    context,
    useMemo(() => resultOverlay("base", isoFC, closureFC, [], [], palette), [isoFC, closureFC, palette]),
  );
  // Охват: перекрытия, изохроны, новый объект и объекты с изменением времени.
  const fit = useMemo(() => {
    const coords = [
      ...coordsOf(closureFC),
      ...coordsOf(isoFC),
      ...coordsOf({ features: origins }),
      ...coordsOf({ features: facFeatures }),
    ];
    return extentOf(coords);
  }, [closureFC, isoFC, origins, facFeatures]);

  if (q.isPending) {
    return (
      <div className={s.workspace}>
        <aside className={s.panel}>
          <Skeleton height={24} />
          <Skeleton height={120} />
        </aside>
      </div>
    );
  }
  if (q.error || !sc) {
    return (
      <div className={s.workspace}>
        <aside className={s.panel}>
          <Link to="/scenarios" className={s.back}>
            <ArrowLeft size={14} aria-hidden /> Все сценарии
          </Link>
          <div className="notice notice-error" role="alert">
            {problemMessage(q.error)}
          </div>
        </aside>
      </div>
    );
  }

  const legend = (
    <>
      <span>
        <span className={s.swatch} style={{ background: "var(--crit)" }} /> потерял доступ или +5 мин и больше
      </span>
      <span>
        <span className={s.swatch} style={{ background: "var(--warn)" }} /> +1–5 мин
      </span>
      <span>
        <span className={s.swatch} style={{ background: "var(--info)" }} /> до +1 мин
      </span>
      <span>
        <span className={s.swatch} style={{ background: "var(--ok)" }} /> быстрее
      </span>
      <span>
        <span className={s.lineSwatch} /> перекрытие
      </span>
    </>
  );

  return (
    <div className={s.workspace}>
      <MapPanel className={s.panel} label="Результаты сценария">
        <div className={s.titleRow}>
          <Link to="/scenarios" className={s.back}>
            <ArrowLeft size={14} aria-hidden /> Все сценарии
          </Link>
          <Badge tone={statusTone[sc.status]}>{statusTitle[sc.status]}</Badge>
        </div>
        <h1 className={s.title}>{sc.name}</h1>
        <Panorama compact kind="impact" />
        {sc.description && <p className={s.muted}>{sc.description}</p>}
        <ParamsBlock sc={sc} />
        {done && !!sc.params.closures?.length && (
          <p className={s.muted}>На базовой карте перекрытия отмечены пунктиром.</p>
        )}
        {done && [facilities, districts, isochrones, closures].some((q) => q.isError) && (
          <div role="alert" className="notice notice-error">
            Загружена только часть результатов.{" "}
            <Button
              onPress={() => {
                for (const q of [facilities, districts, isochrones, closures]) if (q.isError) void q.refetch();
              }}
            >
              Повторить загрузку
            </Button>
          </div>
        )}
        {isActive(sc.status) && <ProgressBlock sc={sc} />}
        {sc.status === "cancelled" && (
          <p role="status" className={s.muted}>
            Расчёт отменён. Условия сохранены. Можно запустить расчёт заново или изменить копию.
          </p>
        )}
        {sc.status === "failed" && (
          <div className="notice notice-error" role="alert">
            {sc.error ?? "Расчёт не удался"}
          </div>
        )}
        {done && sc.summary && (
          <>
            {sc.params.targets.length > 1 && (
              <label className={s.goal}>
                Цель
                <select value={kind} onChange={(event) => setTarget(event.target.value as TargetKind)}>
                  {sc.params.targets.map((t) => (
                    <option key={t} value={t}>
                      {targetTitle[t]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(sc.params.newFacility || sc.params.closedFacilityId) && <CoverageBlock sc={sc} />}
            <TargetBlock summary={sc.summary.targets.find((t) => t.kind === kind)} />
            <NewFacilityBlock sc={sc} />
            <IsoBlock sc={sc} />
            <DistrictsBlock rows={districts.data} />
            {facilities.isPending ? (
              <Skeleton height={40} />
            ) : (
              facilities.isSuccess && <FacilitiesBlock rows={facilities.data} />
            )}
            <p className={s.muted}>
              Расчёт {dateTime(sc.finishedAt)} · {num((sc.summary.durationMs ?? 0) / 1000)} с
              {sc.graphBuiltAt ? `, граф маршрутизации от ${dateTime(sc.graphBuiltAt)}` : ""}.
              {sc.summary.baseReused ? " Использована база с тем же графом." : ""}
            </p>
            {graphWarning(sc.graphBuiltAt) && <p className="notice notice-info">{graphWarning(sc.graphBuiltAt)}</p>}
            <details>
              <summary className="disclosure learn">
                <span>Паспорт расчёта</span>
                <span className="disclosure-state" aria-hidden="true" />
              </summary>
              <p className={s.passport}>{scenarioPassport(sc)}</p>
              <p className={s.muted}>
                Источники — реестр действующих объектов FreightFlow и дорожный граф Valhalla. Модель сравнивает
                доступность по сети. Фактический спрос и пропускная способность складов в оценку не входят.
              </p>
            </details>
            <div className={s.actions}>
              <SaveMaterial
                kind="scenario"
                title={sc.name}
                href={`/scenarios/${sc.id}`}
                passport={scenarioPassport(sc)}
              />
            </div>
          </>
        )}
        {sc.shared ? (
          <p className={s.muted}>
            Только просмотр · <Link to="/workspaces">Рабочие пространства</Link>
          </p>
        ) : (
          <Actions sc={sc} />
        )}
      </MapPanel>
      <div className={s.maps}>
        <MainMap
          style={done && !base ? scenarioStyle : baseStyle}
          fit={fit}
          legend={
            done && !base && (facFeatures.length || closureFC?.features.length) ? (
              <details className={s.key}>
                <summary className="disclosure">Условные обозначения</summary>
                <div>{legend}</div>
              </details>
            ) : undefined
          }
        >
          {done && (
            <fieldset className={s.compare} aria-label="Вариант карты">
              <button type="button" aria-pressed={base} onClick={() => setShowBase(true)}>
                База
              </button>
              <button type="button" aria-pressed={!base} onClick={() => setShowBase(false)}>
                Сценарий
              </button>
            </fieldset>
          )}
        </MainMap>
      </div>
    </div>
  );
}

function ParamsBlock({ sc }: { sc: Scenario }) {
  const profiles = $api.useQuery("get", "/routing/profiles", {}, { staleTime: 300_000 });
  const p = sc.params;
  const profile = profiles.data?.find((x) => x.code === p.profile)?.name ?? p.profile;
  // Описание перекрытий — из итога (длины и площади), до расчёта — из параметров.
  const items = sc.summary
    ? sc.summary.closures.map((c, i) => ({
        key: `${i}:${c.kind}:${c.label}`,
        title: c.label || "Перекрытие",
        note:
          c.kind === "area"
            ? `Область ${num(c.areaKm2 ?? 0, 2)} км², дорог ${num(c.lengthKm, 1)} км`
            : `${plural(c.segments, "участок", "участка", "участков")}, ${num(c.lengthKm, 2)} км`,
      }))
    : (p.closures ?? []).map((c, i) => ({
        key: `${i}:${c.kind}:${c.label ?? ""}`,
        title: c.label || "Перекрытие",
        note: "",
      }));
  return (
    <section className={s.block}>
      <h2>Условия</h2>
      <p>
        {profile} ·{" "}
        {p.zones ? `с правилами зон${p.depart ? `, отправление ${dateTime(p.depart)}` : ""}` : "без правил зон"}
      </p>
      {sc.summary?.zones?.some((z) => z.baseClosed !== z.scenarioClosed) && (
        <ul className={s.list}>
          {sc.summary.zones
            .filter((z) => z.baseClosed !== z.scenarioClosed)
            .map((z) => (
              <li key={z.zone} className={s.muted}>
                {zoneName[z.zone]}: {z.baseClosed ? "закрыта" : "открыта"} → {z.scenarioClosed ? "закрыта" : "открыта"}
              </li>
            ))}
        </ul>
      )}
      {sc.summary?.zones?.every((z) => z.baseClosed === z.scenarioClosed) && p.zoneOverrides && (
        <p className={s.muted}>
          Решения по зонам в сценарии не изменились: закрытая внешняя зона закрывает и внутренние.
        </p>
      )}
      {items.length > 0 && (
        <ul className={s.list}>
          {items.map((c) => (
            <li key={c.key} className={s.item}>
              <span>
                <span className={s.itemTitle}>{c.title}</span>
                {c.note && <span className={s.itemNote}>{c.note}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {p.closedFacilityId && (
        <p>
          Закрытие ·{" "}
          <Link to="/facilities/$facilityId" params={{ facilityId: p.closedFacilityId }}>
            {sc.summary?.closedFacilityName ?? "Карточка объекта"}
          </Link>
        </p>
      )}
      {p.newFacility && !sc.summary?.newFacility?.length && <p>Новый объект · {p.newFacility.name}</p>}
    </section>
  );
}

function ProgressBlock({ sc }: { sc: Scenario }) {
  const { done, total, stage } = sc.progress;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(sc.startedAt ?? sc.createdAt)) / 1000));
  const pct = total > 0 ? Math.min(99, Math.round((done / total) * 100)) : 0;
  return (
    <section className={s.block} aria-live="polite">
      <h2>Расчёт</h2>
      <p className={s.muted}>
        {sc.status === "queued"
          ? "Задание ждёт свободного обработчика."
          : "Сравниваем время в пути для объектов города. Перекрытия могут потребовать нескольких минут."}{" "}
        Можно уйти со страницы и вернуться через «Сценарии».
      </p>
      <div
        className={s.progress}
        role="progressbar"
        aria-label="Ход расчёта"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={total ? pct : undefined}
      >
        <span style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
      <p className={s.muted}>
        {sc.status === "queued" ? "В очереди" : (stage ?? "Считается")}
        {total > 0 ? ` — ${pct} % · ${done} из ${total} этапов` : ""}
        {sc.startedAt && (
          <span style={{ display: "block", marginTop: 6 }}>
            Прошло {Math.floor(seconds / 60)} мин {seconds % 60} с
          </span>
        )}
      </p>
    </section>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className={s.kpi}>
      <span className={s.kpiLabel}>{label}</span>
      <span className={s.kpiValue}>{value}</span>
    </div>
  );
}

/** Ни один объект не доехал до цели в обоих вариантах (медиана пустого набора — 0). */
function unreachable(t: Schemas["ScenarioTargetSummary"]) {
  return t.baseMedian === 0 && t.scenarioMedian === 0 && t.lost === 0 && t.gained === 0;
}

function TargetBlock({ summary }: { summary: Schemas["ScenarioTargetSummary"] | undefined }) {
  if (!summary) {
    return null;
  }
  const unchanged = [
    summary.affected,
    summary.delayMin,
    summary.meanDelay,
    summary.maxDelay,
    summary.lost,
    summary.gained,
    summary.improved,
  ].every((n) => n === 0);
  const metrics = (
    <div className={s.kpis}>
      <Kpi label="Объектов с приростом времени" value={num(summary.affected)} />
      <Kpi label="Суммарный прирост, объекто-мин" value={num(summary.delayMin)} />
      <Kpi label="Средний прирост, мин" value={num(summary.meanDelay, 1)} />
      <Kpi label="Наибольший прирост, мин" value={num(summary.maxDelay, 1)} />
      <Kpi label="Потеряли доступ" value={num(summary.lost)} />
      <Kpi label="Быстрее или получили доступ" value={num(summary.improved + summary.gained)} />
    </div>
  );
  return (
    <section className={s.block}>
      <h2>Реестр · {targetTitle[summary.kind]}</h2>
      {unchanged ? (
        <details className={s.guide}>
          <summary className="disclosure">Без изменений · все показатели</summary>
          {metrics}
        </details>
      ) : (
        metrics
      )}
      {unreachable(summary) ? (
        <p className={s.muted}>
          Цель недостижима ни в базе, ни в сценарии: при этих правилах зон и времени отправления она закрыта для
          выбранного транспорта. Добавьте пропуск, откройте зону или задайте ночное отправление.
        </p>
      ) : (
        <p className={s.muted}>
          Медиана в пути · {num(summary.baseMedian, 1)} → {num(summary.scenarioMedian, 1)} мин
          {summary.blocked > 0 ? ` · в закрытой зоне в сценарии — ${num(summary.blocked)} объектов` : ""}.
        </p>
      )}
    </section>
  );
}

function NewFacilityBlock({ sc }: { sc: Scenario }) {
  const rows = sc.summary?.newFacility;
  if (!rows?.length) return null;
  const name = sc.params.newFacility?.name;
  return (
    <section className={s.block}>
      <h2>Новый объект{name && name !== "Новый объект" ? ` · ${name}` : ""}</h2>
      <table className={s.comparison}>
        <thead>
          <tr>
            <th scope="col">Цель</th>
            <th scope="col">База</th>
            <th scope="col">Сценарий</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.kind}>
              <th scope="row">{targetTitle[r.kind]}</th>
              <td>{minutesText(r.baseMin, r.baseStatus)}</td>
              <td>{minutesText(r.scenarioMin, r.scenarioStatus)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function CoverageBlock({ sc }: { sc: Scenario }) {
  const summary = sc.summary;
  if (!summary) return null;
  const facilities = summary.facilities + Number(!!sc.params.newFacility) - Number(!!sc.params.closedFacilityId);
  return (
    <section className={s.block}>
      <h2>Охват выбранных объектов</h2>
      <p>
        Действующих объектов в реестре до и после изменения · {num(summary.facilities)} → {num(facilities)}
      </p>
      {summary.coverage?.length ? (
        <>
          <table className={s.comparison} aria-label="Зона обслуживания выбранных точек, км²">
            <caption>Общая зона обслуживания, км²</caption>
            <thead>
              <tr>
                <th scope="col">В пути</th>
                <th scope="col">База</th>
                <th scope="col">Сценарий</th>
                <th scope="col">Δ, км²</th>
              </tr>
            </thead>
            <tbody>
              {summary.coverage.map((r) => (
                <tr key={r.minutes}>
                  <th scope="row">{r.minutes} мин</th>
                  <td>{num(r.baseKm2, 2)}</td>
                  <td>{num(r.scenarioKm2, 2)}</td>
                  <td>
                    {r.scenarioKm2 > r.baseKm2 ? "+" : ""}
                    {num(r.scenarioKm2 - r.baseKm2, 2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={s.muted}>
            На карте и в расчёте охвата учитываются только выбранные действующие точки. Пересечения изохрон считаются
            один раз. Для базы исключена новая точка, для сценария — закрытая.
          </p>
        </>
      ) : (
        <p className={s.muted}>
          Зона обслуживания не рассчитана. Проверьте доступность точек и запустите расчёт повторно.
        </p>
      )}
      <p className={s.muted}>
        Время до целей сравнивается для одних и тех же координат. Открытие или закрытие объекта само по себе не меняет
        проезд по дорогам.
      </p>
    </section>
  );
}

function IsoBlock({ sc }: { sc: Scenario }) {
  const rows = sc.summary?.isochrones;
  if (!rows?.length) return null;
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = groups.get(row.origin);
    if (group) group.push(row);
    else groups.set(row.origin, [row]);
  }
  return (
    <section className={s.block}>
      <h2>Изохроны · площадь, км²</h2>
      {sc.params.newFacility && (
        <p className={s.muted}>Для новой точки показан возможный проезд на обоих графах, в том числе до открытия.</p>
      )}
      {[...groups].map(([origin, group]) => (
        <table className={s.comparison} key={origin}>
          <caption>{group[0]?.name || "Без названия"}</caption>
          <thead>
            <tr>
              <th scope="col">В пути</th>
              <th scope="col">База</th>
              <th scope="col">Сценарий</th>
              <th scope="col">
                <abbr title="Изменение площади" aria-label="Изменение площади">
                  Δ, %
                </abbr>
              </th>
            </tr>
          </thead>
          <tbody>
            {group.map((r) => (
              <tr key={r.minutes}>
                <th scope="row">{r.minutes} мин</th>
                <td>{num(r.baseKm2, 1)}</td>
                <td>{num(r.scenarioKm2, 1)}</td>
                <td>{areaChange(r.baseKm2, r.scenarioKm2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      {rows.some((r) => r.baseKm2 <= 0) && (
        <p className={s.muted}>При нулевой базовой площади процент не рассчитывается.</p>
      )}
    </section>
  );
}

const districtRows = 15;

function DistrictsBlock({ rows }: { rows: Schemas["ScenarioDistrict"][] | undefined }) {
  const [all, setAll] = usePageState("all", false);
  if (!rows?.length) return null;
  return (
    <section className={s.block}>
      <h2>По районам ({rows.length})</h2>
      <ul className={s.results}>
        {(all ? rows : rows.slice(0, districtRows)).map((r) => (
          <li key={r.district}>
            <strong>{r.district}</strong>
            <dl>
              <div>
                <dt>Затронуто</dt>
                <dd>
                  {r.affected} из {r.facilities}
                </dd>
              </div>
              <div>
                <dt>Прирост, объекто-мин</dt>
                <dd>{num(r.delayMin, 1)}</dd>
              </div>
              <div>
                <dt>Без доступа</dt>
                <dd>{r.lost}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
      {rows.length > districtRows && (
        <RowsToggle total={rows.length} first={districtRows} all={all} onChange={setAll} />
      )}
    </section>
  );
}

function FacilitiesBlock({ rows }: { rows: Schemas["ScenarioFacility"][] | undefined }) {
  const list = (rows ?? []).filter((r) => r.entity !== "new");
  const [limit, setLimit] = useState(tableRows);
  if (!list.length) return null;
  return (
    <section className={s.block}>
      <h2>Объекты с изменениями ({list.length})</h2>
      <ul className={s.results}>
        {list.slice(0, limit).map((r) => (
          <li key={r.entity}>
            <Link to="/facilities/$facilityId" params={{ facilityId: r.entity }}>
              {r.name || "Без названия"}
            </Link>
            {r.district && <span className={s.itemNote}>{r.district}</span>}
            <dl>
              <div>
                <dt>База</dt>
                <dd>{minutesText(r.baseMin, r.baseStatus)}</dd>
              </div>
              <div>
                <dt>Сценарий</dt>
                <dd>{minutesText(r.scenarioMin, r.scenarioStatus)}</dd>
              </div>
              <div>
                <dt>Изменение</dt>
                <dd>{deltaText(r)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
      {list.length > limit && (
        <Button size="sm" variant="ghost" onPress={() => setLimit((n) => n + tableRows)}>
          Ещё {Math.min(tableRows, list.length - limit)}
        </Button>
      )}
    </section>
  );
}
function Actions({ sc }: { sc: Scenario }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const refresh = () =>
    qc.invalidateQueries({
      predicate: (q) => typeof q.queryKey[1] === "string" && q.queryKey[1].startsWith("/scenarios"),
    });
  const rerun = $api.useMutation("post", "/scenarios/{scenarioId}/rerun");
  const stop = $api.useMutation("post", "/scenarios/{scenarioId}/cancel", { onSettled: () => refresh() });
  const [stopping, setStopping] = useState(false);
  const del = $api.useMutation("delete", "/scenarios/{scenarioId}");
  const [confirm, setConfirm] = useState(false);
  const path = { params: { path: { scenarioId: sc.id } } };
  const busy = isActive(sc.status);
  return (
    <section className={s.block}>
      <div className={s.actions}>
        {busy ? (
          <Button size="sm" isDisabled={stop.isPending} onPress={() => setStopping(true)}>
            {stop.isPending ? "Отмена…" : "Отменить расчёт"}
          </Button>
        ) : (
          <Button
            size="sm"
            onPress={() => rerun.mutate(path, { onSuccess: () => void refresh() })}
            isDisabled={busy || rerun.isPending}
          >
            <RefreshCw size={14} aria-hidden /> Пересчитать
          </Button>
        )}
        <Button size="sm" onPress={() => void navigate({ to: "/scenarios/new", search: { from: sc.id } })}>
          <Copy size={14} aria-hidden /> Изменить копию
        </Button>
        {!busy && (
          <Button size="sm" variant="danger" onPress={() => setConfirm(true)}>
            <Trash2 size={14} aria-hidden /> Удалить
          </Button>
        )}
      </div>
      {stop.error && busy && (
        <p className="notice notice-error" role="alert">
          {problemMessage(stop.error)}
        </p>
      )}
      {busy && (
        <Modal
          isOpen={stopping}
          onOpenChange={setStopping}
          title="Отменить расчёт?"
          description="Условия сохранятся. Позже можно запустить расчёт заново."
          actions={
            <>
              <Button onPress={() => setStopping(false)}>Продолжить расчёт</Button>
              <Button
                variant="danger"
                isDisabled={stop.isPending}
                onPress={() => {
                  setStopping(false);
                  stop.mutate(path);
                }}
              >
                Да, отменить
              </Button>
            </>
          }
        />
      )}
      {(rerun.error || del.error) && (
        <div className="notice notice-error" role="alert">
          {problemMessage(rerun.error ?? del.error)}
        </div>
      )}
      <Modal
        isOpen={confirm}
        onOpenChange={setConfirm}
        title="Удалить сценарий?"
        description={`«${sc.name}» и его результаты будут удалены.`}
        actions={
          <>
            <Button onPress={() => setConfirm(false)}>Отмена</Button>
            <Button
              variant="danger"
              onPress={() =>
                del.mutate(path, {
                  onSuccess: async () => {
                    await refresh();
                    await navigate({ to: "/scenarios" });
                  },
                  onSettled: () => setConfirm(false),
                })
              }
            >
              Удалить
            </Button>
          </>
        }
      />
    </section>
  );
}
