import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { account, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужна учётная запись FF_E2E");
for (const width of [1440, 390]) {
  test.describe(`Слой и экспорт · ${width}`, () => {
    test.use({ viewport: { width, height: width === 390 ? 776 : 900 }, hasTouch: width === 390 });
    for (const scheme of ["light", "dark"] as const) {
      test(`Контур и публикационный PNG · ${scheme}`, async ({ page }) => {
        test.setTimeout(80000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.addInitScript((theme) => localStorage.setItem("ff-theme", theme), scheme);
        await login(page, analyst, "/cartography");
        const canvas = page.locator("main canvas").first();
        await expect(canvas).toBeVisible();
        await page.getByRole("button", { name: "Нарисовать", exact: true }).click();
        await page.getByLabel("Название объекта", { exact: true }).fill("Тестовая площадка");
        const save = page.getByRole("button", { name: "Сохранить в слой" });
        await expect(save).toBeDisabled();
        await canvas.scrollIntoViewIfNeeded();
        for (const position of [
          { x: 64, y: 96 },
          { x: 175, y: 105 },
          { x: 161, y: 189 },
        ]) {
          if (width === 390) await canvas.tap({ position });
          else await canvas.click({ position });
        }
        await expect(save).toBeEnabled();
        await save.click();
        const file = page.waitForEvent("download");
        await page.getByRole("button", { name: "Мои объекты GeoJSON" }).click();
        const layer = JSON.parse(await readFile(await (await file).path(), "utf8"));
        const feature = layer.features[0];
        expect(feature.properties.name).toBe("Тестовая площадка");
        expect(feature.geometry.type).toBe("Polygon");
        expect(feature.geometry.coordinates[0]).toHaveLength(4);
        expect(feature.geometry.coordinates[0][0]).toEqual(feature.geometry.coordinates[0][3]);
        await page.getByText("Публикационный PNG", { exact: true }).click();
        await page.getByLabel("Подпись к карте").fill("Карта квартала");
        const button = page.getByRole("button", { name: "Скачать PNG" });
        await expect(button).toBeEnabled();
        const image = page.waitForEvent("download", { timeout: 24000 });
        await button.click();
        const png = await readFile(await (await image).path());
        expect(png.toString("ascii", 1, 4)).toBe("PNG");
        const box = await canvas.boundingBox();
        expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual((box?.width ?? 0) - 1);
        expect(png.readUInt32BE(20)).toBeGreaterThan(box?.height ?? 0);
        expect(await page.locator("main").evaluate((m) => m.scrollWidth - m.clientWidth)).toBeLessThanOrEqual(1);
      });
    }
  });
}
