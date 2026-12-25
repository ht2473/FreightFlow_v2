import { expect, test } from "@playwright/test";
import { account, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужна учётная запись аналитика");
test("Личная подборка сохраняет ссылку и заметку между посещениями", async ({ page }) => {
  await login(page, analyst, "/territories");
  const response = await page.request.get("/api/v1/territories?kind=district");
  expect(response.ok()).toBe(true);
  const [district] = await response.json();
  const path = `/territories/${district.id}`;
  await page.goto(path);
  await page.getByRole("button", { name: "В подборку", exact: true }).click();
  const form = page.getByRole("dialog");
  const name = `Обзор ${Date.now()}`;
  await form.getByLabel("Личная подборка").click();
  await page.getByRole("option", { name: "Создать подборку…", exact: true }).click();
  await form.getByLabel("Название подборки").fill(name);
  await form.getByLabel("Заметка").fill(name);
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(form).toHaveCount(0);
  await page.goto("/research");
  const item = page.getByRole("article").filter({ hasText: name });
  await expect(item.getByRole("link")).toHaveAttribute("href", path);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(item).toBeVisible();
      expect(await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
  await item.getByRole("button", { name: "Изменить запись" }).click();
  await form.getByLabel("Заметка").fill("Проверить транспортную доступность");
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(item).toContainText("Проверить транспортную доступность");
  await item.getByRole("button", { name: "Убрать из подборки" }).click();
  await form.getByRole("button", { name: "Удалить" }).click();
  await expect(item).toHaveCount(0);
  await page.goto(path);
  await expect(page.getByRole("button", { name: "В подборку", exact: true })).toBeVisible();
});
