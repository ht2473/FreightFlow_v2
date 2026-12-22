import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { account, login } from "./support";

const analyst = account("FF_E2E");

test.skip(!analyst.email || !analyst.password, "нужны FF_E2E_EMAIL и FF_E2E_PASSWORD");

test("Справка API показывает примеры и учитывает способ входа", async ({ page }, info) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, analyst, "/dashboard");
  await page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "API" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "API" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Первый запрос" })).toBeVisible();
  const hooks = page.locator("summary").filter({ hasText: /^Вебхуки$/ });
  await hooks.click();
  await page.getByRole("tab", { name: "Python" }).click();
  await expect(page.getByText(/def verify/)).toBeVisible();
  await page.getByRole("tab", { name: "Node.js" }).click();
  await expect(page.getByText(/function verify/)).toBeVisible();
  await hooks.click();
  await expect(page.getByText(/Версия .+ · найдено \d+/)).toBeVisible({ timeout: 15_000 });
  const spec = await page.request.get("/api/v1/openapi.json");
  expect(spec.status()).toBe(200);
  expect(((await spec.json()) as { openapi: string }).openapi).toMatch(/^3\./);

  const search = page.getByRole("textbox", { name: "Найти операцию" });
  await search.fill("never-found");
  await expect(page.getByText(/Совпадений нет/)).toBeVisible();
  await page.getByRole("button", { name: "Сбросить" }).click();
  await search.fill("listTokens");
  await page.locator("#listTokens summary").click();
  await expect(page.locator("#listTokens")).toContainText("Только в сеансе браузера");
  await expect(page.locator("#listTokens pre")).toHaveCount(0);
  await search.fill("правило");
  const op = page.locator("details").filter({ hasText: "/alert-rules/{ruleId}/check" });
  await expect(op).toBeVisible();
  await expect(page.locator("details").filter({ hasText: "/facilities/points" })).toHaveCount(0);
  await op.locator("summary").click();
  await expect(op.getByText(/Доступ ·/)).toBeVisible();
  await expect(op.getByText(/curl -X POST/)).toBeVisible();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .flatMap((v) => v.nodes.map((n) => [v.id, n.target, n.failureSummary])),
      scheme,
    ).toEqual([]);
    await page.screenshot({ path: info.outputPath(`api-docs-${scheme}.png`), fullPage: true });
  }
  expect(errors).toEqual([]);
});
