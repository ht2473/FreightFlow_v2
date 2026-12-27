import { expect, test } from "@playwright/test";
import { account, axeViolations, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужны FF_E2E_EMAIL и FF_E2E_PASSWORD");
for (const width of [1440, 390]) {
  test.describe(`Проекты · ${width}`, () => {
    test.use({ viewport: { width, height: width === 390 ? 776 : 960 }, hasTouch: width === 390 });
    test("задача, правка, история и обсуждение", async ({ page }, info) => {
      test.setTimeout(90000);
      const stamp = String(Date.now());
      const name = `План ${stamp}`;
      const task = `Проверка ${stamp}`;
      await login(page, analyst, "/workspaces");
      const headers = { "X-FreightFlow-Action": "workspace" };
      const r = await page.request.post("/api/workspaces/", {
        headers,
        data: { organization: `Организация ${stamp}`, name: `Отдел ${stamp}` },
      });
      expect(r.ok()).toBe(true);
      const { space } = (await r.json()) as { space: string };
      try {
        await page.goto(`/workspaces?space=${space}`);
        await page.getByRole("button", { name: "Новый проект" }).click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("textbox", { name: "Название проекта" }).fill(name);
        await dialog.getByRole("button", { name: "Создать", exact: true }).click();
        await page.getByRole("link", { name: new RegExp(name) }).click();
        await page.getByRole("button", { name: "Добавить задачу" }).click();
        await dialog.getByRole("textbox", { name: "Название" }).fill(task);
        await dialog.getByRole("button", { name: "Сохранить" }).click();
        await expect(page.getByText(task, { exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Начать работу" }).click();
        await expect(page.getByRole("button", { name: "Завершить", exact: true })).toBeVisible();
        await page.getByRole("button", { name: "История", exact: true }).click();
        await dialog.getByRole("button", { name: "Восстановить версию 1" }).click();
        await expect(page.getByRole("button", { name: "Начать работу" })).toBeVisible();
        for (const scheme of ["light", "dark"] as const) {
          await page.locator("html").evaluate((root, value) => root.setAttribute("data-theme", value), scheme);
          expect(await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
          expect(await axeViolations(page)).toEqual([]);
          await page.screenshot({ path: info.outputPath(`project-${width}-${scheme}.png`) });
        }
        const query = page.getByLabel("Поиск задач", { exact: true });
        await query.fill("Согласование");
        await expect(page.getByText(task, { exact: true })).toHaveCount(0);
        await query.fill(stamp);
        await expect(page.getByText(task, { exact: true })).toBeVisible();
        await page.getByText("Назначены мне", { exact: true }).click();
        await expect(page.getByText(task, { exact: true })).toHaveCount(0);
        await page.getByRole("button", { name: "Сбросить фильтры" }).click();
        await expect(query).toHaveValue("");
        await page.getByRole("button", { name: "Обсудить", exact: true }).click();
        const composer = page.getByRole("textbox", { name: "Сообщение команде" });
        await composer.fill("Проверить срок");
        await page.getByRole("button", { name: "Отправить", exact: true }).click();
        await expect(page.getByText("Проверить срок", { exact: true })).toBeVisible();
        await expect(composer).toHaveValue("");
        const draft = "Сверю с графиком разгрузки";
        await composer.fill(draft);
        await page.getByRole("button", { name: "Ответить", exact: true }).click();
        const cancel = page.getByRole("button", { name: "Отменить ответ", exact: true });
        await expect(cancel).toBeVisible();
        await expect(composer).toHaveValue(draft);
        await cancel.click();
        await expect(cancel).toBeHidden();
        await expect(composer).toHaveValue(draft);
        if (width === 390) {
          await page.getByRole("button", { name: /Раздел проекта/ }).click();
          await page.getByRole("option", { name: "Календарь" }).click();
        } else await page.getByRole("tab", { name: "Календарь" }).click();
        await expect(page.getByRole("button", { name: "Сегодня" })).toBeVisible();
      } finally {
        await page.request.post(`/api/workspaces/${space}/delete`, { headers, data: {} });
      }
    });
  });
}
