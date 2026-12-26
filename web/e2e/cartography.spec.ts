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
