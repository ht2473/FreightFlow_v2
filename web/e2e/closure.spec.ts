import { expect, test } from "@playwright/test";
import { account, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужна учётная запись аналитика");
test("Закрытие объекта изменяет охват и сохраняет паспорт", async ({ page }) => {
  test.setTimeout(240000);
  page.setDefaultTimeout(12000);
  await login(page, analyst, "/scenarios/new");
  const name = `Проверка охвата ${Date.now()}`;
  await page.getByLabel("Название", { exact: true }).fill(name);
  const field = page.getByRole("combobox", { name: "Какой объект закрыть" });
  await field.click();
  await field.fill("Склад 1");
  await page.getByRole("option").filter({ hasText: "Склад 1" }).first().click();
  await page
    .locator("label")
    .filter({ has: page.getByRole("checkbox", { name: "До центра" }) })
    .click();
  await page
    .locator("label")
    .filter({ has: page.getByRole("checkbox", { name: "До МКАД" }) })
    .click();
  await page.getByRole("button", { name: "Рассчитать", exact: true }).click();
  await page.waitForURL(/\/scenarios\/[0-9a-f-]{36}/);
  await expect(page.getByText("Готов", { exact: true })).toBeVisible({ timeout: 180000 });
  await expect(page.getByRole("table", { name: "Зона обслуживания выбранных точек, км²" })).toBeVisible();
  await page.getByRole("button", { name: "В подборку", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/research");
  const item = page.getByRole("article").filter({ hasText: name });
  await item.getByText("Паспорт расчёта").click();
  await expect(item).toContainText("Закрытие");
  await expect(item).toContainText("Охват за 15 мин");
  const link = await item.getByRole("link").getAttribute("href");
  await item.getByRole("button", { name: "Убрать из подборки" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить" }).click();
  await expect(item).toHaveCount(0);
  if (!link) throw Error("Нет ссылки на сценарий");
  await page.goto(link);
  await page.getByRole("button", { name: "Удалить", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
  await page.waitForURL(/\/scenarios$/);
});
