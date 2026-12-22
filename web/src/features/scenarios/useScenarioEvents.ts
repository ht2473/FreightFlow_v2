import { useQueryClient } from "@tanstack/react-query";
import { useServerEvent } from "@/shared/api/events";
import { isActive, type Scenario } from "./labels";

type Update = Scenario["progress"] & { kind: string; id: string };

export function withProgress(sc: Scenario, e: Update): Scenario {
  if (sc.id !== e.id || !isActive(sc.status)) return sc;
  return { ...sc, status: "running", progress: { stage: e.stage, done: e.done, total: e.total } };
}

export function useScenarioEvents() {
  const qc = useQueryClient();
  useServerEvent("job.progress", (data) => {
    const e = data as Update | null;
    if (e?.kind !== "scenario" || !e.id || !Number.isInteger(e.done) || !Number.isInteger(e.total)) return;
    qc.setQueriesData<Scenario[]>({ queryKey: ["get", "/scenarios"] }, (old) => old?.map((sc) => withProgress(sc, e)));
    qc.setQueriesData<Scenario>(
      { queryKey: ["get", "/scenarios/{scenarioId}", { params: { path: { scenarioId: e.id } } }] },
      (old) => old && withProgress(old, e),
    );
  });
  // По завершении нужны и связанные результаты. После обрыва общий обработчик перечитает все запросы.
  useServerEvent("scenario.computed", () => {
    void qc.invalidateQueries({
      predicate: (q) => typeof q.queryKey[1] === "string" && q.queryKey[1].startsWith("/scenarios"),
    });
  });
}
