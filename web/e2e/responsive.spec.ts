import { expect, test } from "@playwright/test";
import { account, login } from "./support";

const analyst = account("FF_E2E");
const admin = account("FF_DEV_ADMIN");
test.setTimeout(150000);
test.use({ viewport: { width: 390, height: 776 }, hasTouch: true });

test("Панели карты сохраняют вкладку и освобождают место на ПК и телефоне", async ({ page }) => {
  test.skip(!analyst.email);
  await login(page, analyst, "/map");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const canvas = page.locator("main .maplibregl-canvas").first();
  await expect(canvas).toBeVisible({ timeout: 30000 });
  await expect.poll(() => canvas.evaluate((e) => e.clientWidth)).toBe(390);
  const expandDate = page.getByRole("button", { name: /Развернуть шкалу работ/ });
  await expect(expandDate).toHaveAttribute("aria-expanded", "false");
  await expect(button("Легенда")).toHaveAttribute("aria-expanded", "false");
  await expandDate.tap();
  await expect(page.getByText("Работы на дату", { exact: true })).toBeVisible();
  await button("Свернуть шкалу работ").tap();
  await expect(expandDate).toBeVisible();
  await button("Объекты и слои").tap();
  const layers = page.getByRole("tab", { name: "Слои" });
  await layers.tap();
  await button("К карте").tap();
  await expect(layers).toBeHidden();
  await button("Объекты и слои").tap();
  await expect(layers).toHaveAttribute("aria-selected", "true");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(button("Свернуть шкалу работ")).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: /Свернуть панель/ }).click();
  await button("Свернуть меню разделов").click();
  await expect.poll(() => canvas.evaluate((e) => e.clientWidth)).toBe(1440);
  await button("Развернуть меню разделов").click();
  await page.getByRole("button", { name: /Развернуть панель/ }).click();
  await expect(layers).toHaveAttribute("aria-selected", "true");
});
test("Из меню в отчёты, выход из формы без создания", async ({ page }) => {
  test.skip(!analyst.email);
  await login(page, analyst, "/dashboard");
  await page.getByRole("button", { name: /Поиск по системе/ }).tap();
  await page.getByRole("button", { name: "Закрыть поиск" }).tap();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Открыть меню разделов" }).tap();
  await page.getByRole("dialog").getByRole("link", { name: "Отчёты" }).tap();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Сформировать отчёт" }).tap();
  await page.getByRole("dialog").getByRole("button", { name: "Закрыть окно" }).tap();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("tab", { name: "Расписания" }).tap();
  await expect(page.locator("main").getByRole("tabpanel")).toBeVisible();
});
test("Аудит на 320 px: детали, поиск без результатов, сброс и CSV", async ({ page }) => {
  test.skip(!admin.email);
  await page.setViewportSize({ width: 320, height: 640 });
  await login(page, admin, "/admin/audit");
  // На стенде администратору после входа предлагают настроить второй фактор.
  if (new URL(page.url()).pathname === "/setup-2fa") await page.goto("/admin/audit");
  const events = page.locator("main table tbody button");
  await events.first().tap();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("Поиск в журнале").fill("no-event-by-this-value-776");
  await page.getByRole("button", { name: "Найти" }).tap();
  await expect(page.getByText("Записей нет")).toBeVisible();
  await page.getByRole("button", { name: "Сбросить" }).tap();
  await expect(events.first()).toBeVisible();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать CSV" }).tap();
  expect((await file).suggestedFilename()).toMatch(/\.csv$/);
});

for (const width of [320, 1366]) {
  test(`Видимый выход из панелей на экране ${width} px`, async ({ page }) => {
    test.skip(!analyst.email);
    await page.setViewportSize({ width, height: 740 });
    const btn = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
    const exit = async () => {
      const d = page.getByRole("dialog");
      await expect(d).toBeVisible();
      await d.getByRole("button", { name: "Закрыть панель" }).tap({ timeout: 10000 });
      await expect(d).toHaveCount(0);
    };
    await login(page, analyst, "/facilities");
    await btn(/^Уведомления/).tap();
    await exit();
    await btn("Виды").tap();
    await exit();
    if (width < 900) await page.getByText("Таблица", { exact: true }).tap({ timeout: 10000 });
    await btn("Колонки").tap({ timeout: 10000 });
    await exit();
    await page.goto("/analytics");
    await btn(/^Методика:/)
      .first()
      .tap({ timeout: 15000 });
    await exit();
    await page.goto("/map");
    await expect(page.locator("main canvas.maplibregl-canvas").first()).toBeVisible({ timeout: 30000 });
    for (const [start, stop] of [
      ["Измерить расстояние", "Отменить измерение"],
      ["Выделить область", "Отменить выделение области"],
    ] as const) {
      await btn(start).tap({ timeout: 10000 });
      await btn(stop).tap({ timeout: 10000 });
      await expect(btn(start)).toBeVisible();
    }
    await page.goto("/print/quality");
    await page.getByRole("link", { name: /К отчётам/ }).tap({ timeout: 20000 });
    await expect(page.getByRole("heading", { level: 1, name: "Отчёты" })).toBeVisible();
  });
}
test("Выход из администрирования и карточек без изменений", async ({ page }) => {
  test.skip(!admin.email);
  await login(page, admin);
  await page.goto("/admin/users");
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  for (const name of ["Создать", "Пригласить"]) {
    await btn(name).tap({ timeout: 12000 });
    await btn("Закрыть окно").tap({ timeout: 10000 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.goto("/data");
  await page.locator("main tbody tr td").first().tap({ timeout: 12000 });
  await btn("Закрыть").tap({ timeout: 10000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await btn("Открыть меню разделов").tap();
  await btn("Закрыть меню").tap({ timeout: 10000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("График, справка, выгрузка и поиск методик на узких и широких экранах", async ({ page }) => {
  test.skip(!analyst.email);
  await login(page, analyst, "/analytics?tab=series&sm=city.works_active");
  const graph = page.getByRole("img", { name: /Идущие дорожные работы: ряд и прогноз/ });
  const help = page.getByRole("button", { name: /^Методика:/ }).first();
  const key = page.getByRole("group", { name: "Ряды графика" });
  const scores = page.getByRole("table", { name: "Точность моделей на истории" });
  await expect(graph).toBeVisible({ timeout: 30000 });
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 776 });
    await expect
      .poll(() => graph.evaluate((el) => el.clientWidth === el.querySelector("canvas")?.clientWidth))
      .toBe(true);
    expect(await scores.evaluate((el) => el.parentElement?.scrollWidth === el.parentElement?.clientWidth)).toBe(true);
    const a = await key.boundingBox();
    const b = await graph.boundingBox();
    expect((a?.y ?? 0) + (a?.height ?? 0)).toBeLessThan(b?.y ?? 0);
    expect(
      await help.evaluate((el) => {
        const btn = el.parentElement?.querySelector("button")?.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return btn && btn.right < r.left && Math.abs(btn.top + btn.height / 2 - r.top - r.height / 2) < 2;
      }),
    ).toBe(true);
  }
  const forecast = key.getByRole("button", { name: "Прогноз", exact: true });
  await forecast.click();
  await expect(forecast).toHaveAttribute("aria-pressed", "false");
  await forecast.click();
  await expect(forecast).toHaveAttribute("aria-pressed", "true");
  for (const [name, ext] of [
    ["изображение", "png"],
    ["данные", "csv"],
  ] as const) {
    const down = page.waitForEvent("download");
    await page.getByRole("button", { name: `Скачать ${name} графика` }).click();
    expect((await down).suggestedFilename()).toBe(`city.works_active.${ext}`);
  }
  await page.setViewportSize({ width: 320, height: 680 });
  await help.tap();
  await page.getByRole("link", { name: "Все методики" }).tap();
  const target = page.locator('article[id="city.works_active"]');
  await expect(target.getByRole("button", { name: "К поиску" })).toBeInViewport();
  await target.getByRole("button", { name: "К поиску" }).tap();
  const query = page.getByLabel("Поиск по методикам");
  await query.fill("city.works_active");
  await expect(page.locator("article")).toHaveCount(1);
  await query.fill("not-a-method-776");
  await expect(page.getByText("Методики не найдены")).toBeVisible();
  await page.getByRole("button", { name: "Сбросить" }).tap();
  await expect(page.getByText("territory.population_coverage")).toBeVisible();
});
test("Внешние источники доступны для просмотра без кнопок запуска", async ({ page }) => {
  test.skip(!admin.email);
  await login(page, admin);
  await page.goto("/data");
  await page.getByLabel("Поиск источника").fill("mos_bridges");
  const row = page.locator("tbody tr");
  await expect(row).toHaveCount(1);
  test.skip((await row.getByRole("button", { name: "Загрузить" }).count()) > 0, "На стенде разрешена загрузка");
  await row.getByRole("button", { name: /Подробнее/ }).tap();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Закрыть", exact: true }).tap();
  await page.getByRole("button", { name: "Сбросить" }).tap();
  await expect(page.locator("tbody tr").nth(1)).toBeVisible();
});

test("Отчёт качества охватывает источники с отключённым расписанием", async ({ page }) => {
  test.skip(!admin.email);
  await login(page, admin);
  const list = await page.request.get("/api/v1/data/sources");
  expect(list.ok()).toBe(true);
  const all = (await list.json()) as { title: string; code: string }[];
  const quality = await page.request.get("/api/v1/report-data/quality");
  expect(quality.ok()).toBe(true);
  const data = (await quality.json()) as { sources: { code: string }[] };
  expect(data.sources.map((s) => s.code).sort()).toEqual(all.map((s) => s.code).sort());
  await page.goto("/print/quality");
  await expect(page.locator("article tbody tr")).toHaveCount(Math.min(all.length, 60), { timeout: 20000 });
});

test("Секции и мобильные карточки разделены при смене ширины и темы", async ({ page }) => {
  test.skip(!admin.email || !admin.password);
  await login(page, admin, "/regulation");
  for (const path of ["/regulation", "/api-docs", "/data"]) {
    await page.goto(path);
    const cards = page.locator("main section.card");
    await expect(cards.first()).toBeVisible();
    const rows = page.locator("main table[data-cards] tbody tr");
    if (path === "/data") await expect(rows.nth(1)).toBeVisible();
    else await expect(cards.nth(1)).toBeVisible();
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 820 });
        await expect
          .poll(async () =>
            page
              .locator("main h1")
              .first()
              .evaluate((h) => h.clientWidth >= h.scrollWidth && document.documentElement.scrollWidth <= innerWidth),
          )
          .toBe(true);
        if (path === "/data" && width > 900) continue;
        const blocks = path === "/data" ? rows : cards;
        const gaps = await blocks.evaluateAll((items) =>
          items.flatMap((el) => {
            const next = el.nextElementSibling;
            if (!next || !items.some((item) => item === next)) return [];
            return [next.getBoundingClientRect().top - el.getBoundingClientRect().bottom];
          }),
        );
        expect(gaps.length, path).toBeGreaterThan(0);
        expect(Math.min(...gaps), path).toBeGreaterThanOrEqual(10);
      }
    }
  }
});

test("Обстановка — панель действий помещается в шапку на границах адаптивной сетки", async ({ page }) => {
  test.skip(!analyst.email);
  await login(page, analyst, "/operations");
  const header = page.locator('main [data-illustration="works"]');
  await expect(header.getByRole("link", { name: "Отчёт" })).toBeVisible();
  await expect(header.getByRole("button", { name: "Обновить" })).toBeEnabled();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  for (const width of [1600, 1541, 1540, 1481, 1480, 1440, 1439, 1281, 900, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const outside = await header.evaluate((root) => {
      const h = root.getBoundingClientRect();
      return Array.from(root.querySelectorAll("button,a"))
        .filter((el) => {
          const b = el.getBoundingClientRect();
          return b.width > 0 && (b.left < h.left || b.right > h.right || b.top < h.top || b.bottom > h.bottom);
        })
        .map((el) => el.textContent);
    });
    const rows = await header
      .locator("a, button.btn")
      .evaluateAll(
        (els) =>
          new Set(
            els
              .filter((el) => el.getBoundingClientRect().width > 0 && !el.closest('[aria-haspopup="listbox"]'))
              .map((el) => Math.round(el.getBoundingClientRect().y)),
          ).size,
      );
    expect(rows, `Ряд действий при ширине ${width}`).toBe(1);
    expect(outside, `Ширина ${width} пикселей`).toEqual([]);
  }
});

test("Без WebGL 2 остаются доступны таблица аналитики и панель карты",async ({page})=>{
 test.skip(!analyst.email);
 await page.addInitScript(()=>{
   HTMLCanvasElement.prototype.getContext=new Proxy(HTMLCanvasElement.prototype.getContext,{
     apply(target,canvas,args){
       return args[0]==="webgl2"?null:Reflect.apply(target,canvas,args);
     }
   });
 });
 await login(page,analyst,"/analytics");
 const unavailable=page.getByText("Карта недоступна",{exact:true});
 await expect(unavailable).toBeVisible();
 await expect(page.locator("main table").first()).toBeVisible();
 await page.setViewportSize({width:1440,height:840});
 await page.goto("/map");
 await expect(unavailable).toBeVisible();
 await expect(page.getByText("Загрузка карты…",{exact:true})).toBeHidden();
 await expect(page.getByText("Поиск объекта",{exact:true}).first()).toBeVisible();
});
