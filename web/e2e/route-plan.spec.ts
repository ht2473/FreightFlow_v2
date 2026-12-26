import { expect, test } from "@playwright/test";
import { type Itinerary, tripLink } from "../src/features/network/itinerary";
import { emptyWindow } from "../src/features/network/journey";
import { account, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужны FF_E2E_EMAIL и FF_E2E_PASSWORD");
const plan: Itinerary = {
  points: [
    [37.731, 55.729],
    [37.756, 55.7405],
    [37.748, 55.718],
    [37.731, 55.729],
  ],
  fields: {
    grossT: "20",
    heightM: "4",
    widthM: "2,55",
    lengthM: "10",
    payloadT: "11",
    axleLoadT: "10",
    ecoClass: "5",
    hazmat: "",
  },
  windows: [emptyWindow, { ...emptyWindow, service: "15" }, { ...emptyWindow, service: "5" }, emptyWindow],
  departure: "2026-10-14T07:00:00.000Z",
  passes: ["sk:day"],
};

test("план доставки, сохранение машины и стоимость реального рейса", async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await login(page, analyst, "/network");
  await page.goto(tripLink(plan));
  const panel = page.getByRole("complementary", { name: "Построение маршрута" });
  await expect(panel).toBeVisible({ timeout: 25_000 });
  await expect(panel.getByLabel("Отправление", { exact: true })).toHaveValue("2026-10-14T10:00");
  await panel.getByText(/^Окна доставки и обслуживание/).click();
  const first = panel.getByLabel("1 · обслуживание, мин");
  await expect(first).toHaveValue("15");
  await panel.getByRole("button", { name: "Переместить точку 1 ниже" }).click();
  await expect(first).toHaveValue("5");
  await panel.getByRole("button", { name: "Вернуть прежний порядок" }).click();
  await expect(first).toHaveValue("15");
  const matrix = page.waitForResponse((r) => r.url().endsWith("/routing/matrix"));
  await panel.getByRole("button", { name: "Оптимизировать порядок" }).click();
  expect((await matrix).ok()).toBe(true);
  await expect(panel.getByText(/Текущий порядок оптимален|Применить порядок/)).toBeVisible();
  await panel.getByText("Расход топлива и тарифы", { exact: true }).click();
  await panel.getByLabel("Расход, л/100 км").fill("25");
  await panel.getByLabel("Топливо, ₽/л").fill("60");
  await panel.getByText(/^Мои машины/).click();
  await panel.getByLabel("Название машины").fill("Доставка");
  await panel.getByRole("button", { name: "Сохранить машину" }).click();
  await panel.getByLabel("Топливо, ₽/л").fill("71");
  await panel.getByRole("button", { name: "Применить", exact: true }).click();
  await expect(panel.getByLabel("Топливо, ₽/л")).toHaveValue("60");
  const response = page.waitForResponse((r) => r.url().endsWith("/routing/route"));
  await panel.getByRole("button", { name: "Построить маршрут", exact: true }).click();
  const route = await response;
  expect(route.ok()).toBe(true);
  const data = await route.json();
  expect(data.routes[0].legTimesS).toHaveLength(3);
  await panel.getByLabel("Проезд, ₽ · вариант 1").fill("120");
  await panel.getByText(/^Состав затрат/).click();
  await expect(panel.getByText(/^Проезд · 120/)).toBeVisible();
  if (data.routes.length > 1) {
    for (let i = 1; i < data.routes.length; i++) await panel.getByLabel(`Проезд, ₽ · вариант ${i + 1}`).fill("90");
    if (data.routes.every((r: { crossedZones?: string[] }) => r.crossedZones))
      await expect(panel.getByText(/Экономия|Доплата|Затраты совпадают/).first()).toBeVisible();
    await panel.getByRole("button", { name: "Выбрать вариант 2" }).click();
  }
  await panel.getByText(/^Расписание · вариант/).click();
  const schedule = panel.getByText("Обслуживание 15 мин", { exact: true });
  await expect(schedule).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 776 : 900 });
    if (width === 390) await page.getByRole("button", { name: "Построение маршрута", exact: true }).click();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await schedule.scrollIntoViewIfNeeded();
      await expect(schedule).toBeVisible();
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: info.outputPath(`trip-${width}-${colorScheme}.png`) });
    }
  }
  expect(errors).toEqual([]);
});
