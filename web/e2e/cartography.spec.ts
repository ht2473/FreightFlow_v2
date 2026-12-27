import { expect, test } from "@playwright/test";
import { account, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужны FF_E2E_EMAIL и FF_E2E_PASSWORD");
for (const width of [1440, 390]) {
  test.describe(`Картография · ${width}`, () => {
    test.use({ viewport: { width, height: width === 390 ? 776 : 900 }, hasTouch: width === 390 });
    test("поворот, общий компас двух карт и выход из 3D", async ({ page }) => {
      await login(page, analyst, "/cartography");
      const maps = page.locator("main canvas");
      await expect(maps.first()).toBeVisible();
      const mode = page.locator("main select").first();
      await mode.selectOption("buildings");
      const north = page.getByRole("button", { name: "Вернуть север наверх" });
      await expect(north).toHaveCount(1);
      await page.getByText("Сравнить", { exact: true }).click();
      await expect(north).toHaveCount(2);
      await page.getByRole("button", { name: "Повернуть вправо" }).last().click();
      for (const compass of await north.all()) {
        await expect(compass.locator("svg")).toHaveAttribute("style", /rotate\(-30deg\)/);
      }
      await page.getByRole("button", { name: "Отдалить" }).first().click();
      await north.first().click();
      await expect(north.last().locator("svg")).toHaveAttribute("style", /rotate\(0deg\)/);
      await mode.selectOption("points");
      await expect(north).toHaveCount(0);
      await expect(maps).toHaveCount(2);
    });
  });
}

for (const width of [1440, 390]) {
  test.describe(`Выбор точки · ${width}`, () => {
    test.use({ viewport: { width, height: width === 390 ? 776 : 900 }, hasTouch: width === 390 });
    for (const scheme of ["light", "dark"] as const) {
      test(`подсказка, закрепление и выделение зоны · ${scheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await login(page, analyst, "/cartography");
        const canvas = page.locator("main canvas").first();
        await expect(canvas).toBeVisible();
        await expect(page.getByRole("button", { name: "Скачать PNG" })).toBeEnabled();
        await page.getByLabel("Добавить слой").setInputFiles({
          name: "point.csv",
          mimeType: "text/csv",
          buffer: Buffer.from("lon,lat,name\n37.62,55.75,Пункт выдачи"),
        });
        await expect(page.getByText("Свой слой", { exact: true })).toBeVisible();
        const pinned = page.getByRole("button", { name: /Пункт выдачи/ });
        if (width > 900) {
          await expect(async () => {
            await canvas.hover();
            await expect(canvas).toHaveCSS("cursor", "pointer", { timeout: 500 });
          }).toPass({ timeout: 8000 });
          await expect(page.getByRole("tooltip")).toHaveText("Пункт выдачи");
          await canvas.click();
        } else {
          await expect(async () => {
            await canvas.tap();
            await expect(pinned).toBeVisible({ timeout: 500 });
          }).toPass({ timeout: 8000 });
        }
        await expect(pinned).toBeVisible();
        await pinned.click();
        await expect(pinned).toBeHidden();
        await canvas.hover({ position: { x: 25, y: 30 } });
        await expect(canvas).not.toHaveCSS("cursor", "pointer");
        await expect(page.getByRole("tooltip")).toHaveCount(0);
        await page.getByRole("button", { name: "Выделить зону" }).click();
        await expect(canvas).toHaveCSS("cursor", "crosshair");
        await canvas.click();
        await expect(pinned).toBeHidden();
        await expect(page.getByText("Укажите противоположный угол")).toBeVisible();
      });
    }
  });
}

test("Карта и студия используют один холст и сбрасывают поворот при переходе", async ({ page }) => {
  test.setTimeout(60000);
  await login(page, analyst, "/map");
  const canvas = page.locator("main canvas.maplibregl-canvas").first();
  await expect(canvas).toBeVisible();
  const original = await canvas.elementHandle();
  const open = async (href: string) => {
    await page.locator(`nav a[href="${href}"]`).click();
    await page.waitForURL((url) => url.pathname === href);
    await expect(canvas).toBeVisible();
    await expect.poll(() => canvas.evaluate((el, prev) => el === prev, original)).toBe(true);
  };
  await open("/cartography");
  await expect(page.getByRole("button", { name: "Скачать PNG" })).toBeEnabled();
  await page.locator("main select").first().selectOption("buildings");
  await page.getByRole("button", { name: "Повернуть вправо" }).click();
  const north = page.getByRole("button", { name: "Вернуть север наверх" });
  await expect(north.locator("svg")).toHaveAttribute("style", /rotate\(-30deg\)/);
  await open("/map");
  await expect(north).toHaveCount(0);
  await expect(canvas).toHaveAttribute("aria-label", "Карта");
  await open("/cartography");
  await expect(page.getByRole("button", { name: "Скачать PNG" })).toBeEnabled();
  await page.locator("main select").first().selectOption("buildings");
  await expect(north.locator("svg")).toHaveAttribute("style", /rotate\(0deg\)/);
  await original.dispose();
});
