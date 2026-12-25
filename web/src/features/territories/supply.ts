import type { Schemas } from "@/shared/api/client";

type Territory = Schemas["TerritoryRow"];

/** Пропуски в оценках не заменяем нулём. Площадь застройки реестра включает и другие типы объектов. */
export function supply(row: Territory, norm: number | null, actual?: number | null) {
  const people = row.population;
  const complete = row.warehouses !== undefined && row.estimatedWarehouses === row.warehouses;
  const area = actual ?? (row.warehouses === 0 ? 0 : complete ? row.warehouseFloorM2 : undefined);
  const target = norm != null && norm > 0 && people && people > 0 ? (people * norm) / 1000 : undefined;
  return {
    area,
    target,
    perThousand: area !== undefined && people && people > 0 ? (area * 1000) / people : undefined,
    deficit: target !== undefined && area !== undefined ? Math.max(0, target - area) : undefined,
    facilities: people && people > 0 ? (row.facilities * 1000) / people : undefined,
  };
}
