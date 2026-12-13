import { $api } from "@/shared/api/client";
import { can, useMe } from "@/shared/auth";
import { cellClass, Section, Skeleton, tableClass } from "@/shared/ui";
import s from "../analytics/analytics.module.css";
import { MetricHelp } from "../analytics/MetricHelp";
import { metricValue, useMetrics } from "../analytics/metrics";

/** Рассчитанные показатели территории с местом среди районов (округов) и методикой. */
export function TerritoryMetrics({ level, id }: { level: "district" | "okrug"; id: string }) {
  const me = useMe();
  const metrics = useMetrics();
  const q = $api.useQuery(
    "get",
    "/metrics/entity",
    { params: { query: { level, entity: id } } },
    { enabled: can(me.data, "analytics.view") },
  );
  if (!can(me.data, "analytics.view")) {
    return null;
  }
  const peers = level === "district" ? "районов" : "округов";
  return (
    <Section title="Показатели">
      {q.isPending ? (
        <Skeleton height={200} />
      ) : (
        <table className={tableClass} data-cards="" aria-label="Показатели территории">
          <thead>
            <tr>
              <th>Показатель</th>
              <th className={cellClass.right}>Значение</th>
              <th className={cellClass.right}>Место среди {peers}</th>
            </tr>
          </thead>
          <tbody>
            {(q.data ?? []).map((v) => {
              const def = metrics.byCode.get(v.code);
              return (
                <tr key={v.code}>
                  <td>
                    <div className={s.metricTitle}>
                      <span>{def?.title ?? v.code}</span>
                      <MetricHelp def={def} />
                    </div>
                  </td>
                  <td data-label="Значение" className={`${cellClass.right} num`}>
                    {metricValue(v.value, def)}
                  </td>
                  <td data-label={`Место среди ${peers}`} className={`${cellClass.right} num`}>
                    {v.rank} из {v.of}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Section>
  );
}
