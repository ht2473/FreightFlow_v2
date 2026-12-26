import { expect, type Page, test } from "@playwright/test";
import { account, login } from "./support";

const analyst = account("FF_E2E");
test.skip(!analyst.email || !analyst.password, "нужны FF_E2E_EMAIL и FF_E2E_PASSWORD");
const headers = { "X-FreightFlow-Action": "workspace" };

async function share(page: Page, spaceName: string, title: string) {
  const modal = page.getByRole("dialog", { name: "Добавить карту в проект" });
  const group = modal.getByRole("button", { name: /Рабочее пространство/ });
  await group.click();
  await page.getByRole("option", { name: new RegExp(spaceName) }).click();
  await modal.getByRole("textbox", { name: "Название вида" }).fill(title);
  await modal.getByRole("button", { name: "На согласование" }).click();
  const project = page.getByRole("link", { name: "Открыть проект", exact: true });
  await expect(project).toBeVisible();
  const dest = await project.getAttribute("href");
  if (!dest) throw new Error("Ссылка на проект не появилась");
  await page.goto(dest);
  await page.getByText("Только карты", { exact: true }).click();
  const row = page.locator("main li").filter({ hasText: title });
  await expect(row.getByText("На согласовании", { exact: true })).toBeVisible();
  const href = await row.getByRole("link", { name: "Открыть карту", exact: true }).getAttribute("href");
  if (!href) throw new Error("Ссылка на карту не появилась");
  return href;
}

for (const width of [1440, 390]) {
  test.describe("Общие виды · " + width, () => {
    test.use({ viewport: { width, height: width === 390 ? 776 : 960 }, hasTouch: width === 390 });
    test("проект открывает карту со слоями и сравнение снимков в исходном ракурсе", async ({ page }, info) => {
      test.setTimeout(120000);
      const name = "Участок " + Date.now();
      await login(page, analyst, "/workspaces");
      const res = await page.request.post("/api/workspaces/", {
        headers,
        data: { organization: name, name: "Доставка" },
      });
      expect(res.ok()).toBe(true);
      const { space } = (await res.json()) as { space: string };
      try {
        expect(
          (
            await page.request.post("/api/workspaces/" + space + "/create_project", {
              headers,
              data: { name: "Маршруты" },
            })
          ).ok(),
        ).toBe(true);
        await page.goto("/map?c=37.61,55.72&z=12&l=fuel_stations&alpha=fuel_stations:45");
        await expect(page.getByRole("button", { name: "Сохранить изображение карты" })).toBeEnabled({ timeout: 30000 });
        await page.getByRole("button", { name: "Действия с картой" }).click();
        await page.getByRole("menuitem", { name: "Добавить карту в проект" }).click();
        await expect(page.getByRole("dialog")).toContainText("Настроена прозрачность");
        const fuel = await share(page, name, "Заправки на участке");
        const params = new URL(fuel, page.url()).searchParams;
        expect(params.get("alpha")).toBe("fuel_stations:45");
        expect(params.get("l")).toBe("fuel_stations");
        await page.goto(fuel);
        if (width === 390) await page.getByRole("button", { name: "Объекты и слои" }).click();
        await page.getByRole("tab", { name: "Слои" }).click();
        await expect(page.getByRole("switch", { name: "АЗС" })).toBeChecked();
        await expect(page.getByRole("slider", { name: /АЗС/ })).toHaveValue("0.45");
        const dates = (await (await page.request.get("/api/registry/dates")).json()) as string[];
        const day = dates.at(-1);
        expect(day).toBeTruthy();
        await page.goto(
          "/cartography?mode=buildings&c=37.61,55.72&z=15&pitch=40&bearing=30&day=" +
            day +
            "&compare=heat&other=" +
            day +
            "&zone=37.5,55.6:37.7,55.8",
        );
        await page.getByRole("button", { name: "В проект", exact: true }).click({ timeout: 30000 });
        await expect(page.getByRole("dialog")).toContainText("Выделенная зона");
        for (const theme of ["light", "dark"]) {
          await page.locator("html").evaluate((root, value) => root.setAttribute("data-theme", value), theme);
          expect(await page.getByRole("dialog").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
            1,
          );
          await page.screenshot({
            path: info.outputPath("share-" + theme + "-" + width + ".png"),
            animations: "disabled",
          });
        }
        const atlas = await share(page, name, "Сравнение зданий и плотности");
        const saved = new URL(atlas, page.url()).searchParams;
        expect(saved.get("compare")).toBe("heat");
        expect(saved.get("zone")).toBe("37.5,55.6:37.7,55.8");
        expect(Number(saved.get("pitch"))).toBeCloseTo(40);
        expect(Number(saved.get("bearing"))).toBeCloseTo(30);
        expect(Number(saved.get("z"))).toBeCloseTo(15);
        await page.goto(atlas);
        await expect(page.locator("main canvas")).toHaveCount(2);
        await expect(page.getByRole("button", { name: "Вернуть север наверх" }).last().locator("svg")).toHaveAttribute(
          "style",
          /rotate\(-30deg\)/,
          { timeout: 30000 },
        );
        await expect(page.getByRole("button", { name: "Вся Москва" })).toBeVisible();
      } finally {
        await page.request.post("/api/workspaces/" + space + "/delete", { headers, data: {} });
      }
    });
  });
}
