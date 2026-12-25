import type { Schemas } from "@/shared/api/client";

type Cell = Pick<Schemas["SiteCell"], "score" | "values" | "h3">;

export function shortlist<T extends Cell>(cells: T[], minimum: number | null, complete: boolean) {
  return cells.filter((c) => c.score >= (minimum ?? 0) && (!complete || c.values.every((v) => v != null)));
}

/** При равных значениях не назначаем «лучшего». Пропуски исключаются из сравнения. */
export function preferred(cells: Cell[], index: number, benefit: boolean) {
  const values = cells.flatMap((c) => c.values[index] ?? []);
  if (values.length < 2 || Math.min(...values) === Math.max(...values)) return undefined;
  return benefit ? Math.max(...values) : Math.min(...values);
}
