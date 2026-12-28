import { expect, test } from "@playwright/test";
import { account, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужна учётная запись FF_E2E");

for (const width of [1440, 390]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`Переходы между разделами без пустого экрана · ${width} · ${scheme}`, async ({ page }) => {
      test.setTimeout(150000);
      const mobile = width === 390;
      await page.setViewportSize({ width, height: mobile ? 844 : 940 });
      await page.emulateMedia({ colorScheme: scheme });
      await login(page, analyst, "/profile");
      const menu = page.getByRole("button", { name: "Открыть меню разделов" });
      if (mobile) await menu.click();
      const anchors = page.locator("nav a[href]");
      await anchors.first().waitFor();
      const paths = await anchors.evaluateAll((items) =>
        Array.from(new Set(items.map((item) => new URL((item as HTMLAnchorElement).href).pathname))),
      );
      expect(paths).toContain("/dashboard");
      await page.evaluate(() => {
        const blank: string[] = [];
        Object.assign(window, { blank });
        function frame() {
          const main = document.querySelector("main");
          if (!main?.querySelector("canvas,svg") && !main?.textContent?.trim()) blank.push(location.pathname);
          requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      });
      for (const [i, path] of paths.entries()) {
        if (mobile && i > 0) await menu.click();
        await page.locator(`nav a[href="${path}"]`).first().click();
        await page.waitForURL((url) => url.pathname === path);
        const main = page.locator("main");
        await expect(main).toBeVisible();
        await expect(main).not.toContainText("Не удалось показать страницу");
        await expect.poll(() => main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      }
      expect(await page.evaluate(() => Reflect.get(window, "blank"))).toEqual([]);
    });
  }
}
