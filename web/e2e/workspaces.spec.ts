import { expect, test } from "@playwright/test";
import { account, axeViolations, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужны FF_E2E_EMAIL и FF_E2E_PASSWORD");

for (const width of [1440, 390]) {
  test.describe(`Обсуждения команды · ${width}`, () => {
    test.use({ viewport: { width, height: width === 390 ? 776 : 900 }, hasTouch: width === 390 });
    test("объект, новое пространство, публикация и правка комментария, удаление", async ({ page }, info) => {
      test.setTimeout(90_000);
      const stamp = `${width}-${Date.now()}`;
      const organization = `Организация ${stamp}`;
      const name = `Проект ${stamp}`;
      const note = `Проверить подъезд ${stamp}`;
      const edited = `Проверить северный подъезд ${stamp}`;
      await login(page, analyst, "/facilities?type=warehouse");
      const table = page.getByRole("table", { name: "Реестр объектов" });
      const cards = page.getByRole("list", { name: "Реестр объектов" });
      const first =
        width === 390 ? cards.getByRole("button").first() : table.getByRole("row").nth(1).getByRole("button").first();
      await first.click({ timeout: 30000 });
      await page.getByRole("dialog").getByRole("link", { name: "Обсудить", exact: true }).click();
      await expect(page).toHaveURL(/\/workspaces\?.*facility=/);
      await page.getByRole("button", { name: "Создать пространство", exact: true }).click();
      const form = page.getByRole("dialog", { name: "Новое пространство" });
      await expect(form).toBeVisible();
      const org = form.locator('button[aria-haspopup="listbox"]');
      if (await org.count()) {
        await org.click();
        await page.getByRole("option", { name: "Новая организация", exact: true }).click();
      }
      await form.getByRole("textbox", { name: "Название организации" }).fill(organization);
      await form.getByRole("textbox", { name: "Название пространства" }).fill(name);
      const [created] = await Promise.all([
        page.waitForResponse(
          (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/workspaces/",
        ),
        form.getByRole("button", { name: "Создать", exact: true }).click(),
      ]);
      expect(created.ok()).toBe(true);
      const { space } = (await created.json()) as { space: string };
      expect(space).toMatch(/^[a-f0-9-]{36}$/);
      let removed = false;
      try {
        await expect(page).toHaveURL(
          (url) => url.searchParams.get("space") === space && url.searchParams.has("facility"),
        );
        const message = page.getByRole("textbox", { name: `Сообщение для участников «${name}»` });
        await message.fill(note);
        await page.getByRole("button", { name: "Отправить", exact: true }).click();
        await expect(page.getByText(note, { exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Изменить", exact: true }).click();
        await page.getByRole("textbox", { name: "Изменить комментарий" }).fill(edited);
        await page.getByRole("button", { name: "Сохранить", exact: true }).click();
        await expect(page.getByText(edited, { exact: true })).toBeVisible();
        await page.reload();
        await expect(page.getByText(edited, { exact: true })).toBeVisible();
        for (const scheme of ["light", "dark"] as const) {
          // Переопределяем тему только на странице. Профиль общего тестового пользователя не меняем.
          await page.emulateMedia({ colorScheme: scheme });
          await page.locator("html").evaluate((root, value) => root.setAttribute("data-theme", value), scheme);
          await expect(message).toBeVisible();
          expect(await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
          expect(await axeViolations(page)).toEqual([]);
          await page.screenshot({ path: info.outputPath(`discussion-${width}-${scheme}.png`) });
        }
        await page.getByRole("link", { name: "К списку", exact: true }).click();
        const thread = page.locator("li").filter({ hasText: "Комментариев 1 ·" });
        await thread.getByRole("link").click();
        await expect(page.getByText(edited, { exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Удалить комментарий", exact: true }).click();
        await page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
        await expect(page.getByText("Комментариев пока нет.")).toBeVisible();
        await page.locator("main summary").filter({ hasText: "Настройки" }).click();
        await page.getByRole("button", { name: "Удалить пространство", exact: true }).click();
        const prompt = page.getByRole("dialog");
        await expect(prompt).toContainText(name);
        const [deleted] = await Promise.all([
          page.waitForResponse(
            (r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/workspaces/${space}/delete`,
          ),
          prompt.getByRole("button", { name: "Удалить", exact: true }).click(),
        ]);
        expect(deleted.ok()).toBe(true);
        removed = true;
        await expect(page).toHaveURL((url) => !url.searchParams.has("space"));
        expect((await page.request.get(`/api/workspaces/${space}`)).status()).toBe(404);
      } finally {
        if (!removed)
          await page.request.post(`/api/workspaces/${space}/delete`, {
            headers: { "X-FreightFlow-Action": "workspace" },
            data: {},
          });
      }
    });
  });
}
