import { expect, type Page, type TestInfo, test } from "@playwright/test";
import { account, login } from "./support";

async function checkThemes(page: Page, info: TestInfo, section: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.locator("html").evaluate((root, value) => root.setAttribute("data-theme", value), scheme);
    await expect(page.locator("main")).toBeVisible();
    expect(await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({
      animations: "disabled",
      path: info.outputPath(`${section}-${page.viewportSize()?.width}-${scheme}.png`),
    });
  }
}

const admin = account("FF_DEV_ADMIN");
const user = account("FF_E2E");
for (const width of [390, 1440]) {
  test.describe(`Рабочее пространство ${width}`, () => {
    test.use({ viewport: { width, height: 776 }, hasTouch: width < 900 });
    test("Поиск по задаче, прокрутка профиля и возврат", async ({ page }, info) => {
      test.skip(!user.email);
      await login(page, user, "/dashboard");
      await page.getByRole("button", { name: "Поиск по системе" }).click();
      await page.getByRole("dialog").locator("input").first().fill("пароль");
      await page.getByRole("menuitem", { name: /Пароль и/ }).click();
      await expect(page.locator("#security")).toBeInViewport();
      await checkThemes(page, info, "profile");
      await expect(page.locator("main")).toBeVisible();
      expect(
        await page.evaluate(() => {
          const main = document.querySelector("main");
          if (!main) return null;
          main.scrollTop = main.scrollHeight;
          window.scrollTo(0, 100000);
          return [window.scrollY, main.scrollWidth - main.clientWidth];
        }),
      ).toEqual([0, 0]);
      await page.getByRole("button", { name: "Меню пользователя" }).click();
      await page.getByRole("menuitem", { name: "Знакомство с системой" }).click();
      await page.getByRole("button", { name: "Далее" }).click();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });
    test("Права роли и переход от пользователя к аудиту", async ({ page }) => {
      test.skip(!admin.email);
      await login(page, admin, "/admin/roles");
      if (new URL(page.url()).pathname === "/setup-2fa") await page.goto("/admin/roles");
      await page
        .getByRole("button", { name: /Права роли/ })
        .first()
        .click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Поиск прав").fill("map.view");
      await expect(dialog.locator("li")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await page.goto("/admin/users");
      await page.locator("tbody tr button").first().click();
      await dialog.getByRole("button", { name: "Журнал действий" }).click();
      await expect(page.getByText(/Убрать фильтр по инициатору/)).toBeVisible();
      await page.getByRole("button", { name: "Сбросить" }).click();
      await expect(page.getByText(/Убрать фильтр по инициатору/)).toHaveCount(0);
    });
  });
}
