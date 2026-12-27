import { expect, test } from "@playwright/test";
import type { Board, Profile } from "../src/features/fleet/dispatch";
import { account, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужны FF_E2E_EMAIL и FF_E2E_PASSWORD");

test("Сводка, предрейсовая проверка и цена доставки", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, analyst, "/dashboard");
  const profiles = await page.request.get("/api/v1/routing/profiles");
  expect(profiles.ok()).toBe(true);
  const [profile] = (await profiles.json()) as Profile[];
  if (!profile) throw Error("Нет профиля для маршрута");

  // Изолируем смену, расчёт пути выполняет маршрутизатор стенда.
  const space = {
    id: "dispatch-test",
    name: "Доставка",
    organization: "Тесты",
    owner: "a",
    organizationId: "o",
    role: "owner",
  };
  const order = {
    id: "A",
    number: "A-1",
    kg: 50,
    liters: 150,
    point: { label: "Получатель", lon: 37.756, lat: 55.7405 },
    due: "23:59",
    canceled: false,
  };
  const board: Board = {
    revision: 1,
    editable: true,
    dates: [],
    members: [{ id: "a", name: "Смена 1" }],
    departure: "00:00",
    depot: { label: "Склад", lon: 37.731, lat: 55.729 },
    vehicles: [
      {
        id: "car",
        name: "Фургон",
        profile: profile.code,
        kg: Math.min(1000, profile.payloadT * 1000),
        liters: 5000,
        offline: false,
      },
    ],
    orders: [order, { ...order, id: "B", number: "B-2" }],
    trips: [{ vehicleId: "car", dispatcher: "a", stops: ["A"] }],
  };
  await page.route("**/api/workspaces/", (r) => r.fulfill({ json: [space] }));
  await page.route("**/api/v1/fleet/**", (r) => {
    expect(r.request().method()).toBe("GET");
    return r.fulfill({ json: board });
  });
  await page.goto("/fleet");
  const main = page.locator("main");
  await main.getByRole("button", { name: /^Без машины/ }).click();
  await expect(main.getByText("B-2", { exact: true })).toBeVisible();
  await expect(main.getByText("A-1", { exact: true })).toHaveCount(0);
  await main.getByRole("button", { name: /^До выезда/ }).click();
  await main.getByRole("button", { name: "Отметить выезд" }).click();
  const review = page.getByRole("dialog", { name: /Проверка рейса/ });
  await expect(review.getByText("Состав и загрузка проверены")).toBeVisible();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    for (const theme of ["light", "dark"]) {
      await page.locator("html").evaluate((root, value) => root.setAttribute("data-theme", value), theme);
      expect(await review.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
  const ready = page.waitForResponse((r) => r.url().endsWith("/routing/route"));
  await review.getByRole("button", { name: "Проверить сроки по дорогам" }).click();
  expect((await ready).ok()).toBe(true);
  await expect(review.getByText(/A-1 · до/)).toBeVisible();
  const url = await review.getByRole("link", { name: "Маршрут и пропуска" }).getAttribute("href");
  if (!url) throw Error("Нет ссылки на расчёт рейса");
  await review.getByRole("button", { name: "Назад" }).click();
  await page.goto(url);
  const panel = page.getByRole("complementary", { name: "Построение маршрута" });
  await panel.getByRole("button", { name: "Построить маршрут", exact: true }).click();
  await panel.getByLabel("Проезд, ₽ · вариант 1").fill("100");
  await panel.getByText("Рентабельность рейса", { exact: true }).click();
  await panel.getByLabel("Выручка за рейс, ₽").fill("1000");
  await panel.getByLabel("Прочие расходы, ₽").fill("200");
  await panel.getByLabel("Комиссия с выручки, %").fill("10");
  await panel.getByLabel("Целевая маржа, %").fill("20");
  await expect(panel.getByText("Прибыль · 600 ₽")).toBeVisible();
  await expect(panel.getByText(/Цена для маржи 20 % · 428,58 ₽/)).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 820 });
    if (width === 390) await page.getByRole("button", { name: "Построение маршрута", exact: true }).click();
    for (const theme of ["light", "dark"]) {
      await page.locator("html").evaluate((root, value) => root.setAttribute("data-theme", value), theme);
      await expect(panel.getByText("Прибыль · 600 ₽")).toBeVisible();
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
});
