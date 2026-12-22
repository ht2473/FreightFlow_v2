import { expect, test } from "@playwright/test";
import { account, axeViolations, login } from "./support";

const analyst = account("FF_E2E");

test.skip(!analyst.email || !analyst.password, "нужны FF_E2E_EMAIL и FF_E2E_PASSWORD");

test("регулирование: зоны и правила с основаниями, грузовой каркас, документы", async ({ page }, info) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Знаки загружаются отдельно. Для пустого стенда сохраняем ответ API и добавляем контрольные строки.
  await page.route("**/api/v1/regulation/signs", async (route) => {
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    const json = await response.json();
    if (!json.restrictionSigns)
      Object.assign(json, {
        active: 181,
        restrictionSigns: 181,
        matched: 166,
        ambiguous: 7,
        unmatched: 8,
        restrictions: 160,
        types: [
          {
            code: "3.4",
            name: "Движение грузовых автомобилей запрещено",
            count: 172,
            matched: 160,
            ambiguous: 7,
            unmatched: 5,
          },
          {
            code: "3.33",
            name: "Движение транспортных средств с взрывчатыми и легковоспламеняющимися грузами запрещено",
            count: 9,
            matched: 6,
            ambiguous: 0,
            unmatched: 3,
          },
        ],
        conflicts: [
          { type: "sign_not_in_osm", kind: "hgv_ban", segments: 161 },
          { type: "osm_not_signed", kind: "maxwidth", segments: 12 },
        ],
      });
    await route.fulfill({ response, json });
  });
  await login(page, analyst, "/regulation");
  // Первый показ раздела в режиме разработки ждёт сборки модуля графиков.
  await expect(page.getByRole("heading", { level: 1, name: "Регулирование" })).toBeVisible({ timeout: 30_000 });

  const zones = page.locator("section", { has: page.getByRole("heading", { name: "Правила для грузовиков" }) });
  for (const zone of ["Садовое кольцо", "Третье транспортное кольцо", "МКАД"]) {
    await expect(zones.getByRole("heading", { level: 3, name: zone })).toBeVisible();
  }
  // У правила — действие, условия и правовое основание; неподтверждённые отмечены.
  const night = zones.getByRole("listitem").filter({ hasText: "Ночной пропуск зоны «МКАД»" }).first();
  await expect(night.getByText("РММ более 3,5 т · 23:00–07:00")).toBeVisible();
  await night.locator("summary").click();
  await expect(night.getByText(/Основание:.*379-ПП/)).toBeVisible();
  await expect(zones.getByText("не подтверждено").first()).toBeVisible();
  await expect(page.getByText(/правил[а]? не подтвержден/)).toBeVisible();

  const docs = page.locator("section", {
    has: page.getByRole("heading", { name: "Правовые основания и официальные страницы" }),
  });
  await expect(docs.getByRole("link", { name: /Об ограничении движения грузового автотранспорта/ })).toBeVisible();

  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(800);
    expect(await axeViolations(page)).toEqual([]);
    await page.screenshot({ path: info.outputPath(`regulation-${scheme}.png`), fullPage: true });
  }
  await page.emulateMedia({ colorScheme: "light" });

  const signs = page.locator("section", { has: page.getByRole("heading", { name: "Знаки и ограничения" }) });
  await expect(signs.getByRole("cell", { name: /Движение грузовых автомобилей запрещено/ })).toBeVisible();
  await expect(signs.getByRole("cell", { name: "Знак есть, в OSM ограничения нет" }).first()).toBeVisible();
  const table = signs.getByRole("table", { name: "Виды знаков" });
  const total = table.getByRole("columnheader", { name: "Всего" });
  await total.getByRole("button").press("Enter");
  await expect(total).toHaveAttribute("aria-sort", "descending");
  const counts = () =>
    table
      .locator("tbody tr td:nth-child(2)")
      .evaluateAll((cells) => cells.map((c) => Number(c.textContent?.replace(/\D/g, ""))));
  const descending = await counts();
  expect(descending).toEqual([...descending].sort((a, b) => b - a));
  await total.getByRole("button").click();
  await expect(total).toHaveAttribute("aria-sort", "ascending");
  expect(await counts()).toEqual([...descending].reverse());
  for (const width of [1440, 1120, 901, 900, 390, 320]) {
    await page.setViewportSize({ width, height: 780 });
    await expect
      .poll(() =>
        table.evaluate(
          (t) =>
            t.scrollWidth <= t.clientWidth + 1 &&
            t.getBoundingClientRect().right <= innerWidth &&
            [...t.querySelectorAll("th,td")].every((c) => c.scrollWidth <= c.clientWidth + 1),
        ),
      )
      .toBe(true);
  }
  await expect(table.locator("tbody td[data-label='Всего']").first()).toBeVisible();
  await signs.getByRole("button", { name: "Сортировать по убыванию" }).click();
  expect(await counts()).toEqual(descending);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(total).toHaveAttribute("aria-sort", "descending");
  const frame = page.locator("section", { has: page.getByRole("heading", { name: "Грузовой каркас" }) });
  const passes = page.locator("section", { has: page.getByRole("heading", { name: "Пропуска грузового транспорта" }) });
  const permits = page.locator("section", { has: page.getByRole("heading", { name: /Спецразрешения/ }) });
  for (const [name, section] of [
    ["signs", signs],
    ["frame", frame],
    ["passes", passes],
    ["permits", permits],
    ["documents", docs],
  ] as const) {
    await section.scrollIntoViewIfNeeded();
    await section.screenshot({ path: info.outputPath(`regulation-${name}.png`) });
  }

  // Грузовой каркас открывается на карте со своим слоем.
  if (await frame.getByText("Перечень улиц ещё не загружен").isVisible()) {
    return;
  }
  await frame.getByRole("link", { name: "На карте" }).click();
  await expect(page).toHaveURL(/\/map\?.*cargo_frame/);
  await page.getByRole("tab", { name: "Слои" }).click();
  await expect(page.getByRole("switch", { name: "Грузовой каркас" })).toBeChecked();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath("cargo-frame-map.png") });
  expect(errors).toEqual([]);
});
