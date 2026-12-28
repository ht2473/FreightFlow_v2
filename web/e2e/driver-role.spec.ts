import { expect, test } from "@playwright/test";
import { account, login } from "./support";

const user = "b3640a6c-25bc-45c4-80a3-4f4b24cf8537";
const space = "2edbee76-f4f7-4624-b09c-d56bdb73e8cd";
const day = "2026-12-28";
const vehicleId = "e215b093-284d-4c8c-82db-18365e763d38";
const orderId = "cec0489c-21a6-4494-995d-0a979f45113b";
const assignment = "55850b70-43ea-4cb0-a3c8-ba0841db86cd";

for (const width of [1440, 390]) {
  for (const theme of ["light", "dark"] as const) {
    test.describe(`Мои рейсы · ${width} · ${theme}`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 930 }, hasTouch: width === 390, colorScheme: theme });
      test("Доступ водителя, отправка отметки и отзыв назначения", async ({ page }) => {
        // В собранном приложении сервер проверяет сессию до загрузки SPA.
        const analyst = account("FF_E2E");
        if (analyst.email && analyst.password) await login(page, analyst, "/dashboard");
        const unexpected: string[] = [];
        let sent = false,
          revoked = false;
        const board = {
          editable: true,
          revision: 1,
          departure: "09:00",
          dates: [day],
          depot: { label: "Склад на юге Москвы" },
          members: [{ id: "operator", name: "Диспетчер" }],
          vehicles: [{ id: vehicleId, name: "Фургон 12" }],
          trips: [
            {
              id: "trip",
              vehicleId,
              driverId: user,
              dispatcher: "operator",
              assignment,
              stops: [orderId],
              started: day + "T06:00:00Z",
            },
          ],
          orders: [
            {
              id: orderId,
              number: "Ю-102",
              point: { label: "Каширское шоссе, 19" },
              due: "14:30",
              kg: 750,
              liters: 2300,
            },
          ],
        };
        await page.route("/api/**", async (route) => {
          const req = route.request();
          const path = new URL(req.url()).pathname;
          if (path === "/api/v1/me")
            return route.fulfill({
              json: {
                id: user,
                email: "driver@example.org",
                name: "Водитель смены",
                roles: ["driver"],
                permissions: ["fleet.drive"],
              },
            });
          if (path === "/api/v1/me/settings") return route.fulfill({ json: { theme } });
          if (path === "/api/system/notice") return route.fulfill({ json: {} });
          if (path === "/api/driver/assignments")
            return route.fulfill({
              json: {
                assignments: revoked
                  ? []
                  : [
                      {
                        space,
                        date: day,
                        organization: "Служба доставки",
                        name: "Южный распределительный центр",
                        active: 1,
                        trips: 1,
                      },
                    ],
              },
            });
          if (path === `/api/driver/${space}/${day}`) {
            if (revoked) return route.fulfill({ status: 404, json: { status: 404, title: "Назначение недоступно" } });
            if (req.method() === "POST") {
              const edit = req.postDataJSON();
              expect(req.headers()["x-freightflow-action"]).toBe("fleet");
              expect(edit).toMatchObject({
                action: "driverEvent",
                assignment,
                revision: 1,
                event: { orderId, kind: "arrived" },
              });
              sent = true;
              return route.fulfill({
                json: { ...board, revision: 2, trips: [{ ...board.trips[0], events: [edit.event] }] },
              });
            }
            return route.fulfill({ json: board });
          }
          unexpected.push(path);
          return route.fulfill({ status: 403, json: {} });
        });
        await page.goto("/fleet");
        await expect(page).toHaveURL(/\/driver$/);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.getByText("Каширское шоссе, 19", { exact: false })).toBeVisible();
        await expect(page.getByRole("button", { name: /Поиск по системе/ })).toHaveCount(0);
        await page.keyboard.press("Control+k");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        expect(await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        await page.getByRole("button", { name: "На месте" }).click();
        await expect(page.getByRole("button", { name: "Начать разгрузку" })).toBeVisible();
        await expect.poll(() => sent).toBe(true);
        await expect(page.getByText(/В очереди ·/)).toHaveCount(0);
        revoked = true;
        await page.getByRole("button", { name: "Обновить список" }).click();
        await expect(page.getByText("Нет назначенных рейсов")).toBeVisible();
        await expect(page.getByText("Каширское шоссе, 19", { exact: false })).toHaveCount(0);
        await page.goto("/profile");
        await expect(page.getByRole("heading", { name: "Личные данные" })).toBeVisible();
        await expect(page.getByText(/Токены API|Вебхуки|История поиска|Уведомления/)).toHaveCount(0);
        expect(unexpected).toEqual([]);
      });
    });
  }
}
