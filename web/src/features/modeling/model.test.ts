import { expect, it } from "vitest";
import { applyPlan, demand, distance, type Link, linkTime, type Network, simulate } from "./model";
import { stress } from "./resilience";

function link(from: number, to: number, minutes: number, id: number): Link {
  return { id, name: "", from, to, minutes, local: false, km: minutes / 2, point: [0, 0], lanes: 1, line: [] };
}
const net: Network = {
  version: 1,
  profile: "truck_12",
  builtAt: "",
  excluded: [],
  zones: [
    { node: 7, name: "A", facilities: 1, buildings: 0, offset: 0, point: [37, 55] },
    { node: 24, name: "Б", facilities: 1, buildings: 100, offset: 0, point: [37.01, 55] },
  ],
  links: [link(7, 24, 10, 1), link(24, 7, 10, -1), link(7, 9, 7, 2), link(9, 24, 7, 3)],
};
const input = { trips: 100, capacity: 1000, decay: 30, factor: 500, weight: "facilities" } as const;
it("разделяет потери связности и изменение пробега доступных рейсов", () => {
  const { od, runs } = simulate({ net, input, plans: [] });
  const run = runs[0];
  if (!run) throw Error();
  const req = { net, input, od, run, selected: 0, both: true, limit: 12 };
  const r = stress(req)[0];
  expect(r?.lost).toBe(50);
  expect(r?.before).toBe(100);
  expect(r?.after).toBe(0);
  expect(r?.km).toBe(100);
  expect(r?.worst[0]?.lost).toBe(true);
  expect(r?.delay).toBeCloseTo((50 * 4) / 60, 4);
  expect(stress({ ...req, both: false })[0]?.lost).toBe(0);
  expect(stress({ ...req, selected: -1 })).toHaveLength(1);
  expect(run.served).toBe(100);
});
it("время по парам воспроизводит итог по участкам при перераспределении потока", () => {
  const { od, runs } = simulate({ net, input: { ...input, capacity: 10 }, plans: [] });
  const run = runs[0];
  if (!run) throw Error();
  expect(od.reduce((a, n, i) => a + (n * (run.travel[i] ?? 0)) / 60, 0)).toBeCloseTo(run.hours, 5);
  expect(od.reduce((a, n, i) => a + n * (run.mileage[i] ?? 0), 0)).toBeCloseTo(run.km, 5);
});
it("сохраняет спрос и учитывает направление при закрытии участка", () => {
  const { od, runs } = simulate({
    net,
    input,
    plans: [
      { name: "Объезд", changes: [{ kind: "ban", id: 1 }] },
      { name: "Нет пути", changes: [{ kind: "ban", id: -1 }] },
    ],
  });
  expect([...od]).toEqual([0, 50, 50, 0]);
  expect(runs[0]?.km).toBe(500);
  expect(runs[0]?.emissions).toBe(250);
  expect(runs[1]?.lost).toBe(0);
  expect(runs[1]?.km).toBe(600);
  expect(runs[1]?.flow).toEqual(new Float64Array([0, 50, 50, 50]));
  expect(runs[2]?.lost).toBe(50);
  expect(runs[2]?.served).toBe(50);
  expect(net.links[0]?.minutes).toBe(10);
});
it("разгружает дорогу при насыщении, пересчитывает развязку и грузовую нагрузку", () => {
  const { runs, sensitivity } = simulate({
    net,
    input: { ...input, capacity: 10, factor: null },
    plans: [{ name: "Расширение", changes: [{ kind: "junction", id: 1, lanes: 10, minutes: 9 }] }],
  });
  expect(runs[0]?.flow[2]).toBeGreaterThan(0);
  expect(runs[1]?.flow[2]).toBe(0);
  expect(runs[0]?.emissions).toBeNull();
  expect(sensitivity[0]?.served).toBe(80);
  expect(sensitivity[1]?.served).toBe(120);
  expect(sensitivity[2]?.hours).toBeGreaterThan(sensitivity[3]?.hours ?? Infinity);
  expect(linkTime(link(1, 2, 10, 3), 100, 100)).toBeCloseTo(11.5);
});
it("учитывает оба направления новой дороги и проверяет длину", () => {
  const road = { kind: "road", from: 0, to: 1, speed: 30, km: 1, lanes: 2 } as const;
  expect(distance([37, 55], [37.01, 55])).toBeCloseTo(0.638, 2);
  expect(() => applyPlan(net, [{ ...road, km: 0.1 }])).toThrow();
  const { runs } = simulate({ net, input, plans: [{ name: "Проект", changes: [road] }] });
  expect(runs[1]?.km).toBe(100);
  expect(runs[1]?.hours).toBeCloseTo(100 / 30, 3);
});
it("исключает пары без весов, не подставляет неизвестные значения", () => {
  expect(() => demand(net, { ...input, weight: "buildings" })).toThrow();
  expect(() => simulate({ net, input: { ...input, capacity: 0 }, plans: [] })).toThrow();
});
it("учитывает улучшение найденного пути и штраф при проезде по локальной дороге", () => {
  const links = [
    link(7, 24, 30, 1),
    link(24, 7, 10, -1),
    link(7, 9, 1, 2),
    link(9, 24, 1, 3),
    link(7, 10, 1, 4),
    link(10, 9, 1, 5),
  ];
  const { runs } = simulate({ net: { ...net, links }, input, plans: [] });
  expect(runs[0]?.flow[0]).toBe(0);
  const local = links.map((l) => ({ ...l, local: l.id === 2 }));
  expect(simulate({ net: { ...net, links: local }, input, plans: [] }).runs[0]?.flow[4]).toBeGreaterThan(0);
});
