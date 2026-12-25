import { Link } from "@tanstack/react-router";
import { FlaskConical, Network, Plus } from "lucide-react";
import { Guard } from "@/app/Guard";
import { ShareButton } from "@/features/workspaces/ShareButton";
import { $api, problemMessage } from "@/shared/api/client";
import { dateTime } from "@/shared/format";
import { Badge, EmptyState, PageHeader, Section, Skeleton } from "@/shared/ui";
import { isActive, minutesText, paramsSummary, statusTitle, statusTone, targetTitle } from "./labels";
import s from "./scenario.module.css";
import { useScenarioEvents } from "./useScenarioEvents";

export function ScenariosPage() {
  return (
    <Guard permission="scenarios.manage">
      <ScenarioList />
    </Guard>
  );
}

function ScenarioList() {
  useScenarioEvents();
  const list = $api.useQuery(
    "get",
    "/scenarios",
    {},
    { refetchInterval: (q) => (q.state.data?.some((sc) => isActive(sc.status)) ? 5000 : false) },
  );
  return (
    <>
      <PageHeader
        illustration="junction"
        title="Сценарии"
        actions={
          <>
            <Link to="/network/analysis" className="btn btn-sm">
              <Network size={14} aria-hidden /> Устойчивость сети
            </Link>
            <Link to="/scenarios/new" search={{}} className="btn btn-sm btn-primary">
              <Plus size={14} aria-hidden /> Новый сценарий
            </Link>
          </>
        }
      />
      <Section title="Мои сценарии">
        {list.isPending ? (
          <Skeleton height={64} />
        ) : list.error ? (
          <div className="notice notice-error" role="alert">
            {problemMessage(list.error)}
          </div>
        ) : list.data.length === 0 ? (
          <EmptyState
            illustration="scenarios"
            icon={<FlaskConical size={22} />}
            title="Сценариев пока нет"
            action={
              <Link to="/scenarios/new" search={{}} className="btn btn-primary">
                <Plus size={15} aria-hidden /> Новый сценарий
              </Link>
            }
          >
            Выберите перекрытие, измените правила зон или добавьте объект.
          </EmptyState>
        ) : (
          <ul className={s.list}>
            {list.data.map((sc) => {
              const result = sc.summary;
              return (
                <li key={sc.id} className={s.scenarioEntry}>
                  <Link to="/scenarios/$scenarioId" params={{ scenarioId: sc.id }} className={s.scenarioLink}>
                    <span className={s.scenarioHead}>
                      <span>{sc.name}</span>
                      <Badge tone={statusTone[sc.status]}>{statusTitle[sc.status]}</Badge>
                    </span>
                    <span className={s.muted}>
                      {[paramsSummary(sc.params), dateTime(sc.createdAt)].filter(Boolean).join(" · ")}
                    </span>
                    {isActive(sc.status) && (
                      <span className={s.muted}>
                        {sc.progress.stage ?? statusTitle[sc.status]}
                        {sc.progress.total > 0 ? ` · ${sc.progress.done} из ${sc.progress.total}` : ""}
                      </span>
                    )}
                    {sc.status === "done" &&
                      (result?.targets.length ? (
                        result.targets.map((t) => {
                          const added = result.newFacility?.find((f) => f.kind === t.kind);
                          const changed = t.affected + t.lost + t.gained + t.improved > 0;
                          return (
                            <span key={t.kind} className={s.outcomes}>
                              <strong>{targetTitle[t.kind]}</strong>
                              {added && (
                                <span>
                                  Новый объект <b>{minutesText(added.scenarioMin, added.scenarioStatus)}</b>
                                </span>
                              )}
                              {!added && !changed && <span>Без изменений</span>}
                              {changed && (
                                <>
                                  <span>
                                    Дольше в пути <b>{t.affected}</b>
                                  </span>
                                  <span>
                                    Потеряли доступ <b>{t.lost}</b>
                                  </span>
                                  <span>
                                    Быстрее <b>{t.improved}</b>
                                  </span>
                                  <span>
                                    Получили доступ <b>{t.gained}</b>
                                  </span>
                                </>
                              )}
                            </span>
                          );
                        })
                      ) : (
                        <span className={s.muted}>Нет сводки по целям</span>
                      ))}
                  </Link>
                  {sc.status === "done" && <ShareButton kind="scenario" id={sc.id} title={sc.name} />}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}
