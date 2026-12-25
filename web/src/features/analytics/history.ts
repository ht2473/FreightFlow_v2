import type { FeatureCollection } from "geojson";
import type { Schemas } from "@/shared/api/client";

export type HistoryMode = "change" | "percent" | "total";
type Row = Pick<Schemas["TerritoryRow"], "id" | "name" | "residentsByYear">;
export function populationHistory(areas: Row[], from: number, to: number, mode: HistoryMode) {
  return areas
    .flatMap((row) => {
      const a = row.residentsByYear?.find((v) => v.year === from)?.value;
      const b = row.residentsByYear?.find((v) => v.year === to)?.value;
      if (b === undefined) return [];
      if (mode === "total") return [{ id: row.id, name: row.name, value: b }];
      if (a === undefined || from >= to || (mode === "percent" && a === 0)) return [];
      return [{ id: row.id, name: row.name, value: mode === "percent" ? ((b - a) * 100) / a : b - a }];
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "ru"));
}

/** Из текущей картограммы нужны только границы. Не подмешиваем в исторический слой современные значения. */
export function historyMap(
  geo: FeatureCollection | undefined,
  rows: ReturnType<typeof populationHistory>,
): FeatureCollection {
  const values = new Map(rows.map((r) => [r.id, r]));
  const features =
    geo?.features.flatMap((f) => {
      const r = values.get(f.properties?.entity);
      if (!r || !f.geometry) return [];
      return [{ ...f, properties: { entity: r.id, label: r.name, value: r.value } }];
    }) ?? [];
  return { type: "FeatureCollection", features };
}
