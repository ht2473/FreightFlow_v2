import { expect, it } from "vitest";
import { supply } from "./supply";

const area = {
  id: "a",
  name: "A",
  kind: "district" as const,
  population: 1200,
  facilities: 3,
  buildingAreaM2: 30000,
  areaKm2: 10,
  poi: 1,
  worksActive: 0,
  warehouseFloorM2: 650,
  warehouses: 2,
  estimatedWarehouses: 2,
};
it("сравнивает площадь складов, а не застройку всех объектов", () => {
  expect(supply(area, 1000)).toMatchObject({ area: 650, target: 1200, deficit: 550, facilities: 2.5 });
  expect(supply(area, 1000, 1250).deficit).toBe(0);
  expect(supply(area, 1000, 0).deficit).toBe(1200);
});
it("не приравнивает неполный реестр площадей к отсутствию складов", () => {
  expect(supply({ ...area, estimatedWarehouses: 1 }, 1000).deficit).toBeUndefined();
  expect(supply({ ...area, warehouses: 0, estimatedWarehouses: 0 }, 1000).deficit).toBe(1200);
  expect(supply({ ...area, population: 0 }, 1000).perThousand).toBeUndefined();
  expect(supply(area, null).deficit).toBeUndefined();
});
