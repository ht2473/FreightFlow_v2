import { expect, test } from "@playwright/test";
import { account, login } from "./support";

const analyst = account("FF_E2E");
const admin = account("FF_DEV_ADMIN");
test.setTimeout(150000);
test.use({ viewport: { width: 390, height: 776 }, hasTouch: true });

test("Панели карты сохраняют вкладку и освобождают место на ПК и телефоне", async ({ page }) => {
  test.skip(!analyst.email);
  await login(page, analyst, "/map");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const canvas = page.locator("main .maplibregl-canvas").first();
  await expect(canvas).toBeVisible({ timeout: 30000 });
  await expect.poll(() => canvas.evaluate((e) => e.clientWidth)).toBe(390);
  await button("Свернуть шкалу работ").tap();
  await page.getByRole("button", { name: /Развернуть шкалу работ/ }).tap();
  await button("Объекты и слои").tap();
  const layers = page.getByRole("tab", { name: "Слои" });
  await layers.tap();
  await button("К карте").tap();
  await expect(layers).toBeHidden();
  await button("Объекты и слои").tap();
  await expect(layers).toHaveAttribute("aria-selected", "true");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: /Свернуть панель/ }).click();
  await button("Свернуть меню разделов").click();
  await expect.poll(() => canvas.evaluate((e) => e.clientWidth)).toBe(1440);
  await button("Развернуть меню разделов").click();
  await page.getByRole("button", { name: /Развернуть панель/ }).click();
  await expect(layers).toHaveAttribute("aria-selected", "true");
});
test("Из меню в отчёты, выход из формы без создания", async ({ page }) => {
  test.skip(!analyst.email);
  await login(page, analyst, "/dashboard");
  await page.getByRole("button", { name: /Поиск по системе/ }).tap();
  await page.getByRole("button", { name: "Закрыть поиск" }).tap();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Открыть меню разделов" }).tap();
  await page.getByRole("dialog").getByRole("link", { name: "Отчёты" }).tap();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Сформировать отчёт" }).tap();
  await page.getByRole("dialog").getByRole("button", { name: "Закрыть окно" }).tap();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("tab", { name: "Расписания" }).tap();
  await expect(page.locator("main").getByRole("tabpanel")).toBeVisible();
});
test("Аудит на 320 px: детали, поиск без результатов, сброс и CSV", async ({ page }) => {
  test.skip(!admin.email);
  await page.setViewportSize({ width: 320, height: 640 });
  await login(page, admin, "/admin/audit");
  // На стенде администратору после входа предлагают настроить второй фактор.
  if (new URL(page.url()).pathname === "/setup-2fa") await page.goto("/admin/audit");
  const events = page.locator("main table tbody button");
  await events.first().tap();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("Поиск в журнале").fill("no-event-by-this-value-776");
  await page.getByRole("button", { name: "Найти" }).tap();
  await expect(page.getByText("Записей нет")).toBeVisible();
  await page.getByRole("button", { name: "Сбросить" }).tap();
  await expect(events.first()).toBeVisible();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать CSV" }).tap();
  expect((await file).suggestedFilename()).toMatch(/\.csv$/);
});

for (const width of [320, 1366]) {
  test(`Видимый выход из панелей на экране ${width} px`, async ({ page }) => {
    test.skip(!analyst.email);
    await page.setViewportSize({ width, height: 740 });
    const btn = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
    const exit = async () => {
      const d = page.getByRole("dialog");
      await expect(d).toBeVisible();
      await d.getByRole("button", { name: "Закрыть панель" }).tap({ timeout: 10000 });
      await expect(d).toHaveCount(0);
    };
    await login(page, analyst, "/facilities");
    await btn(/^Уведомления/).tap();
    await exit();
    await btn("Виды").tap();
    await exit();
    if (width < 900) await page.getByText("Таблица", { exact: true }).tap({ timeout: 10000 });
    await btn("Колонки").tap({ timeout: 10000 });
    await exit();
    await page.goto("/analytics");
    await btn(/^Методика:/)
      .first()
      .tap({ timeout: 15000 });
    await exit();
    await page.goto("/map");
    await expect(page.locator("main canvas.maplibregl-canvas").first()).toBeVisible({ timeout: 30000 });
    for (const [start, stop] of [
      ["Измерить расстояние", "Отменить измерение"],
      ["Выделить область", "Отменить выделение области"],
    ] as const) {
      await btn(start).tap({ timeout: 10000 });
      await btn(stop).tap({ timeout: 10000 });
      await expect(btn(start)).toBeVisible();
    }
    await page.goto("/print/quality");
    await page.getByRole("link", { name: /К отчётам/ }).tap({ timeout: 20000 });
    await expect(page.getByRole("heading", { level: 1, name: "Отчёты" })).toBeVisible();
  });
}
test("Выход из администрирования и карточек без изменений", async ({ page }) => {
  test.skip(!admin.email);
  await login(page, admin);
  await page.goto("/admin/users");
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  for (const name of ["Создать", "Пригласить"]) {
    await btn(name).tap({ timeout: 12000 });
    await btn("Закрыть окно").tap({ timeout: 10000 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.goto("/data");
  await page.locator("main tbody tr td").first().tap({ timeout: 12000 });
  await btn("Закрыть").tap({ timeout: 10000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await btn("Открыть меню разделов").tap();
  await btn("Закрыть меню").tap({ timeout: 10000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
