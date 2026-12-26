import { expect, type Locator, type Page, test } from "@playwright/test";
import { type Itinerary, tripLink } from "../src/features/network/itinerary";
import { emptyWindow } from "../src/features/network/journey";
import type { Schemas } from "../src/shared/api/client";
import { account, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужны FF_E2E_EMAIL и FF_E2E_PASSWORD");

const plan: Itinerary = {
  points: [
    [37.731, 55.729],
    [37.756, 55.7405],
    [37.748, 55.718],
    [37.731, 55.729],
  ],
  fields: {
    grossT: "20",
    heightM: "4",
    widthM: "2,55",
    lengthM: "10",
    payloadT: "11",
    axleLoadT: "10",
    ecoClass: "5",
    hazmat: "",
  },
  windows: [emptyWindow, { ...emptyWindow, service: "15" }, { ...emptyWindow, service: "5" }, emptyWindow],
  departure: "2026-10-14T07:00:00.000Z",
  passes: ["sk:day"],
};

async function checkWidth(page: Page, block: Locator, route = false) {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 776 : 900 });
    if (route && width === 390) await page.getByRole("button", { name: "Построение маршрута", exact: true }).click();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await block.scrollIntoViewIfNeeded();
      await expect(block).toBeVisible();
      expect(await block.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
}

function signed(text: string | null) {
  return Number.parseFloat((text ?? "").replaceAll(/\s/g, "").replace("−", "-").replace(",", "."));
}

test("Рейс с остановками: проверка выручки и пересчёт в Valhalla", async ({ page }) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, analyst, "/network");
  await page.goto(tripLink(plan));
  const panel = page.getByRole("complementary", { name: "Построение маршрута" });
  await panel.getByText("Расход топлива и тарифы", { exact: true }).click();
  await panel.getByLabel("Пробег, ₽/км").fill("25");
  const replies: { body: Schemas["RouteRequest"]; line: Schemas["RouteLine"] }[] = [];
  const posts: Schemas["RouteRequest"][] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/routing/route")) posts.push(r.postDataJSON());
  });
  const response = page.waitForResponse((r) => r.url().endsWith("/routing/route"));
  await panel.getByRole("button", { name: "Построить маршрут", exact: true }).click();
  const base = await response;
  expect(base.ok()).toBe(true);
  const initial = ((await base.json()) as Schemas["RouteResult"]).routes[0];
  if (!initial) throw new Error("Valhalla не вернула маршрут");
  expect(initial.legTimesS).toHaveLength(3);
  await panel.getByLabel("Проезд, ₽ · вариант 1").fill("120");
  await panel.getByText("Рентабельность рейса", { exact: true }).click();
  await panel.getByLabel("Выручка за рейс, ₽").fill("10000");
  await panel.getByLabel("Прочие расходы, ₽").fill("200");
  await panel.getByLabel("Комиссия с выручки, %").fill("10");
  const margin = panel.getByLabel("Целевая маржа, %");
  await margin.fill("90");
  await expect(panel.getByText(/Сумма комиссии и целевой маржи/)).toBeVisible();
  await margin.fill("20");
  const earned = panel.getByText(/^Прибыль ·/);
  await expect(earned).toBeVisible();
  expect(signed(((await earned.textContent()) ?? "").split("·")[1] ?? "")).toBeCloseTo(8680 - 25 * initial.lengthKm, 1);
  await expect(panel.getByText(/^Цена для маржи 20 %/)).toBeVisible();
  await panel.getByText(/^Влияние остановок/).click();
  const impact = panel
    .locator("details")
    .filter({ has: page.locator("summary").filter({ hasText: "Влияние остановок" }) });
  expect(posts).toHaveLength(1);
  for (const i of [1, 2]) {
    const next = page.waitForResponse((r) => r.url().endsWith("/routing/route"));
    await impact.getByRole("button", { name: "Рассчитать без остановки", exact: true }).first().click();
    const res = await next;
    expect(res.ok()).toBe(true);
    const body = res.request().postDataJSON() as Schemas["RouteRequest"];
    expect(body).toEqual({ ...posts[0], alternates: 0, points: posts[0]?.points.filter((_, idx) => idx !== i) });
    const line = ((await res.json()) as Schemas["RouteResult"]).routes[0];
    if (!line) throw new Error(`Нет маршрута без остановки ${i}`);
    replies.push({ body, line });
    await expect(impact.locator("dl")).toHaveCount(i);
    const values = (
      await impact
        .locator("dl")
        .nth(i - 1)
        .locator("dd")
        .allTextContents()
    ).map(signed);
    const delta = line.lengthKm - initial.lengthKm;
    expect(values[0]).toBeCloseTo(delta, 1);
    expect(values[1]).toBeCloseTo((line.timeS - initial.timeS) / 60, 0);
    const total = (route: Schemas["RouteLine"]) => route.legTimesS?.reduce((a, b) => a + b, 0) ?? Number.NaN;
    expect(values[2]).toBeCloseTo((total(line) - total(initial)) / 60 - (i === 1 ? 15 : 5), 0);
    expect(values[3]).toBeCloseTo(delta * 25, 1);
  }
  await panel.getByLabel("Пробег, ₽/км").fill("40");
  await expect(impact.getByText("Рассчитано · 2 из 2")).toBeVisible();
  const revised = await impact.locator("dl").first().locator("dd").last().textContent();
  expect(signed(revised)).toBeCloseTo(((replies[0]?.line.lengthKm ?? 0) - initial.lengthKm) * 40, 1);
  expect(posts).toHaveLength(3);
  await checkWidth(page, panel, true);
  expect(errors).toEqual([]);
});

test("Прогноз: оценка точности для выбранного горизонта", async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, analyst, "/forecasting");
  const report = page.getByRole("region", { name: "Достоверность прогноза" });
  await expect(report).toBeVisible({ timeout: 25000 });
  for (const annual of [true, false]) {
    if (!annual) await page.getByRole("tab", { name: "Ввод объектов" }).click();
    await expect(report).toBeVisible();
    await report.getByText("Как проверяли прогноз?", { exact: true }).click();
    const training = report.getByRole("table", { name: "Выбор модели на один шаг" }).locator("tbody tr");
    await expect(training.first()).toBeVisible();
    const horizon = page.getByRole("button", { name: annual ? /Год оценки/ : /Горизонт, кварталов/ });
    for (const step of [1, 2]) {
      await horizon.click();
      await page
        .getByRole("option")
        .nth(step - 1)
        .click();
      await expect(report).toContainText(`Горизонт в периодах · ${step}.`);
      const checks = Math.max(0, (await training.count()) - step);
      await expect(report).toContainText(
        `Горизонт в периодах · ${step}. Сопоставимых прогнозов в прошлом · ${checks}.`,
      );
      if (checks) {
        const rows = report
          .getByRole("table", { name: "Исторические прогнозы на выбранный горизонт" })
          .locator("tbody tr");
        await expect(rows).toHaveCount(checks);
        const deviations = await rows.locator("td:last-child").allTextContents();
        const average = deviations.reduce((sum, v) => sum + Math.abs(signed(v)), 0) / checks;
        const shown = signed(await report.locator("dl dd").first().textContent());
        expect(Math.abs(shown - average)).toBeLessThan(0.11);
      } else await expect(report.getByText(/Проверить этот горизонт пока нельзя/)).toBeVisible();
      if (checks < 10) await expect(report.getByText(/Ориентировочный диапазон/)).toHaveCount(0);
    }
    await checkWidth(page, report);
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  expect(errors).toEqual([]);
});
