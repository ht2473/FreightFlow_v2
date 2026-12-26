import { useQuery } from "@tanstack/react-query";

export type RecordState = {
  name: string | null;
  type: string;
  status: string;
  address: string | null;
  lon: number;
  lat: number;
  district: string | null;
  area: number | null;
  floors: number | null;
  levels: number | null;
  source: string;
  confidence: number;
};
export type Observation = RecordState & { id: string };
export type CheckSummary = Record<string, { total: number; failed: number; critical: number }>;
export function useRegistry<T>(path: string, enabled = true) {
  return useQuery({
    queryKey: ["registry", path],
    enabled,
    staleTime: 60000,
    queryFn: async ({ signal }): Promise<T> => {
      const res = await fetch("/api/registry/" + path, { signal });
      if (!res.ok) throw Error("Реестр недоступен");
      return res.json();
    },
  });
}
export const useDates = () => useRegistry<string[]>("dates");
export const useSnapshot = (day?: string) => useRegistry<Observation[]>("snapshot?day=" + day, Boolean(day));
export const dayLabel = (day: string) => day.split("-").reverse().join(".");
export const fields: Record<keyof RecordState, string> = {
  name: "Название",
  type: "Тип",
  status: "Статус",
  address: "Адрес",
  lon: "Долгота",
  lat: "Широта",
  district: "Район",
  area: "Площадь застройки, м²",
  floors: "Площадь этажей, м²",
  levels: "Этажность",
  source: "Источник",
  confidence: "Достоверность",
};
export const changed = (a: RecordState, b: RecordState) =>
  (Object.keys(fields) as (keyof RecordState)[]).filter((k) => a[k] !== b[k]);
export function compareDays(a: Observation[], b: Observation[]) {
  const prev = new Map(a.map((r) => [r.id, r]));
  const next = new Set(b.map((r) => r.id));
  const result: { row: Observation; note: string }[] = [];
  for (const row of b) {
    const old = prev.get(row.id);
    const note = old
      ? changed(old, row)
          .map((k) => fields[k])
          .join(", ")
      : "Добавлен";
    if (note) result.push({ row, note });
  }
  for (const row of a) if (!next.has(row.id)) result.push({ row, note: "Выбыл из активных" });
  return result;
}
export function concerns(rows: Observation[]) {
  const groups = new Map<string, Observation[]>();
  for (const row of rows) {
    const key = row.type + "|" + row.name?.trim().toLowerCase();
    if (row.name?.trim()) {
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
  }
  const byId = new Map<string, string[]>();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.lat - b.lat);
    for (const [i, row] of list.entries()) {
      for (let j = i + 1; j < list.length; j++) {
        const other = list[j];
        if (!other || other.lat - row.lat > 0.00028) break;
        const dx = (row.lon - other.lon) * 111320 * Math.cos((row.lat * Math.PI) / 180);
        if (Math.hypot(dx, (row.lat - other.lat) * 111320) <= 30) {
          for (const [x, y] of [
            [row, other],
            [other, row],
          ] as const) {
            const ids = byId.get(x.id) ?? [];
            if (ids.length < 3) ids.push(y.id);
            byId.set(x.id, ids);
          }
        }
      }
    }
  }
  return rows
    .flatMap((row) => {
      const notes: string[] = [];
      if (!row.name?.trim()) notes.push("Нет названия");
      if (!row.address?.trim()) notes.push("Нет адреса");
      if (row.area === null) notes.push("Нет площади");
      if (
        (row.area !== null && row.area <= 0) ||
        (row.levels !== null && row.levels < 1) ||
        (row.area !== null && row.floors !== null && row.floors < row.area)
      )
        notes.push("Проверить площадь и этажность");
      const matches = byId.get(row.id) ?? [];
      if (matches.length) notes.unshift("Возможный дубль");
      return notes.length ? [{ row, notes, matches }] : [];
    })
    .sort((a, b) => b.matches.length - a.matches.length || b.notes.length - a.notes.length);
}
