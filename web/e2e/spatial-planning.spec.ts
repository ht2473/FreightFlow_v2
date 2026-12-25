import { expect, type Page, test } from "@playwright/test";
import { account, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужны FF_E2E_EMAIL и FF_E2E_PASSWORD");
test.setTimeout(120_000);

// Реальные идентификаторы районов и границы, фиксированные значения только в ответе браузеру.
// Проверка не зависит от того, за какие годы Росстат загружен в тестовую базу.
async function districts(page: Page) {
  await page.route("**/api/v1/territories?kind=district", async (route) => {
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    const rows = await response.json();
    expect(rows.length).toBeGreaterThanOrEqual(4);
    const json = rows.slice(0, 4).map((r: Record<string, unknown>, i: number) => ({
      ...r,
      facilities: 8 - i,
      warehouses: 2,
      estimatedWarehouses: i === 0 ? 1 : 2,
      warehouseFloorM2: 500,
      population: 1200 + i * 10,
      populationYear: 2025,
      residentsByYear: [...(i === 3 ? [] : [{ year: 2024, value: 1000 }]), { year: 2025, value: 1200 + i * 10 }],
    }));
    await route.fulfill({ response, json });
  });
}

async function checkWidths(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expect
        .poll(() => page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
    }
  }
}

test("Сравнение территорий учитывает неполные данные, ручную площадь и смену уровня", async ({ page }) => {
  await districts(page);
  await login(page, analyst, "/territories");
  await page.getByRole("button", { name: "Сравнить территории" }).click();
  const table = page.getByRole("table", { name: "Сравнение территорий" });
  await expect(table.getByRole("columnheader")).toHaveCount(3);
  await page.getByRole("button", { name: "Добавить территорию" }).click();
  await page.getByRole("button", { name: "Добавить территорию" }).click();
  await expect(table.getByRole("columnheader")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Добавить территорию" })).toHaveCount(0);
  await expect(page).toHaveURL(/compare=/);
  const target = page.locator("input").and(page.getByLabel(/Целевая площадь на 1 000 жителей/));
  await target.fill("1000");
  await target.press("Tab");
  const deficit = table.getByRole("row", { name: /Дефицит/ }).getByRole("cell");
  await expect(deficit.nth(0)).toHaveText("—");
  await expect(deficit.nth(1)).toHaveText("710");
  await page.getByText("Уточнить площадь складов и посмотреть методику").click();
  const actual = page
    .locator("input")
    .and(page.getByLabel(/, всего м²/))
    .first();
  await actual.fill("800");
  await actual.press("Tab");
  await expect(deficit.nth(0)).toHaveText("400");
  await checkWidths(page);
  await page.getByRole("radio", { name: "Округа", exact: true }).click();
  await expect(table).toHaveCount(0);
  await expect(page).not.toHaveURL(/compare=/);
});

test("Динамика населения исключает пропуски, показывает год и переключает легенду", async ({ page }) => {
  await districts(page);
  await login(page, analyst, "/analytics?tab=history");
  const table = page.getByRole("table", { name: /Население ·/ });
  await expect(table.getByRole("row")).toHaveCount(4, { timeout: 30000 });
  const map = page.getByRole("region", { name: /Население ·/ });
  await expect(map.locator("canvas")).toBeVisible({ timeout: 30000 });
  await page.getByRole("button", { name: /Изменение, чел\./ }).click();
  await page.getByRole("option", { name: "Изменение, %" }).click();
  await expect(table.getByRole("row").nth(1)).toContainText("+22 %");
  await page.getByRole("button", { name: /Изменение, %/ }).click();
  await page.getByRole("option", { name: "Численность, чел." }).click();
  await expect(table.getByRole("row")).toHaveCount(5);
  const legend = page.getByRole("button", { name: "Легенда", exact: true });
  await expect(legend).toHaveAttribute("aria-expanded", "true");
  await checkWidths(page);
  await expect(legend).toHaveAttribute("aria-expanded", "false");
  await legend.click();
  await expect(page.getByRole("list", { name: "Легенда картограммы" })).toBeVisible();
});
