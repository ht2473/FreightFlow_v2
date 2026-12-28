import { expect, test } from "@playwright/test";
import type { Board, Edit } from "../src/features/fleet/dispatch";
import { account, login } from "./support";

const operator = account("FF_E2E");
test.skip(
  !operator.email || !operator.password || process.env.FF_E2E_TEST_FLEET !== "1",
  "Запускается в изолированной тестовой базе с FF_E2E_TEST_FLEET=1",
);
test("Назначение, добровольная передача точки и доставка после потери связи и закрытия вкладки", async ({
  page,
  context,
}) => {
  test.setTimeout(95000);
  await login(page, operator, "/workspaces");
  const organization = `Водитель ${Date.now()}`;
  const headers = { "X-FreightFlow-Action": "workspace" };
  const result = await page.request.post("/api/workspaces/", { headers, data: { organization, name: "Смена" } });
  expect(result.status()).toBe(200);
  const { space } = (await result.json()) as { space: string };
  expect(space).toBeTruthy();
  const day = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const path = `/api/v1/fleet/${space}/${day}`;
  let revision = 0;
  const send = async (data: Edit) => {
    const response = await page.request.post(path, {
      headers: { "X-FreightFlow-Action": "fleet" },
      data: { ...data, revision },
    });
    expect(response.status(), data.action).toBe(200);
    const board = (await response.json()) as Board;
    revision = board.revision;
    return board;
  };
  try {
    await send({ action: "vehicle", profile: "van_35", name: "Фургон", kg: 1000, liters: 3000 });
    await send({ action: "shift", clock: "00:00", point: { label: "Склад", lon: 37.731, lat: 55.729 } });
    await send({
      action: "order",
      name: "A-1",
      kg: 50,
      liters: 400,
      clock: "23:59",
      point: { label: "Клиент", lon: 37.756, lat: 55.7405 },
    });
    const board = await send({ action: "plan" });
    const [trip] = board.trips;
    const [member] = board.members;
    if (!trip || !member) throw Error("Нет рейса или сотрудника");
    const pair = { vehicleId: trip.vehicleId, tripId: trip.id ?? trip.vehicleId };
    await send({ action: "assignDriver", driverId: member.id, ...pair });
    await send({ action: "start", ...pair });
    await page.goto("/fleet");
    const select = page.getByRole("button", { name: /Организация и пространство/ });
    await select.click();
    await page.getByRole("option", { name: new RegExp(organization) }).click();
    const main = page.locator("main");
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 776 : 960 });
      for (const scheme of ["light", "dark"]) {
        await page.locator("html").evaluate((root, value) => root.setAttribute("data-theme", value), scheme);
        for (const name of ["Диспетчерский центр", "Водитель"]) {
          await main.getByRole("tab", { name, exact: true }).click();
          await expect(main.getByRole("tabpanel")).toContainText("A-1");
          expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        }
      }
    }
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ longitude: 37.74, latitude: 55.73, accuracy: 20 });
    await main.getByRole("button", { name: "Передать мою точку" }).click();
    await expect(main.getByText(/Передано в/)).toBeVisible();
    await context.setOffline(true);
    await expect(main.getByText("Без связи", { exact: true })).toBeVisible();
    await main.getByRole("button", { name: "На месте" }).click();
    await main.getByRole("button", { name: "Начать разгрузку" }).click();
    await main.getByRole("button", { name: "Доставлено", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Подтвердить" }).click();
    await expect(main.getByText("В очереди · 3")).toBeVisible();
    const queued = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("ff-driver:2:")));
    expect(queued).toHaveLength(3);
    const reopened = await context.newPage();
    await page.close();
    await context.setOffline(false);
    await reopened.goto(`/fleet?space=${space}&day=${day}`);
    const desk = reopened.locator("main");
    await desk.getByRole("tab", { name: "Водитель", exact: true }).click();
    await expect(desk.getByText(/Завершён в/).first()).toBeVisible({ timeout: 16000 });
    await expect(desk.getByText(/В очереди ·/)).toHaveCount(0);
    expect(await reopened.evaluate((keys) => keys.every((k) => localStorage.getItem(k) === null), queued)).toBe(true);
    const after = (await (await context.request.get(path)).json()) as Board;
    expect(after.trips[0]?.finished).toBeTruthy();
    expect(after.trips[0]?.position).toBeUndefined();
    expect(after.trips[0]?.events?.map((e) => e.kind)).toEqual(["arrived", "unloading", "delivered"]);
    expect(after.orders[0]?.delivered).toBe(after.trips[0]?.finished);
  } finally {
    await context.setOffline(false);
    expect((await context.request.post(`/api/workspaces/${space}/delete`, { headers, data: {} })).ok()).toBeTruthy();
  }
});
