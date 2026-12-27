import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DriverDesk } from "./DriverDesk";
import type { Board, Edit } from "./dispatch";
import { appendEvent, queueKey, readQueue } from "./driverQueue";

vi.mock("@/shared/auth", () => ({ useMe: () => ({ data: { id: "user" } }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

const day = "2026-12-28";
const key = queueKey("user", "x", day);
function fixture() {
  const orderId = crypto.randomUUID();
  const vehicleId = crypto.randomUUID();
  const assignment = crypto.randomUUID();
  const board: Board = {
    editable: true,
    orders: [
      {
        id: orderId,
        point: { label: "Скрытый адрес", lon: 37.62, lat: 55.74 },
        number: "42",
        kg: 1,
        liters: 1,
        canceled: false,
        due: "11:15",
      },
    ],
    trips: [
      {
        vehicleId,
        driverId: "user",
        dispatcher: "other",
        assignment,
        started: new Date().toISOString(),
        stops: [orderId],
      },
    ],
    revision: 1,
    vehicles: [],
    dates: [],
    departure: "11:00",
    members: [],
  };
  const item = {
    tripId: vehicleId,
    vehicleId,
    assignment,
    event: {
      orderId,
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      kind: "arrived" as const,
    },
  };
  return { board, item };
}

it("после закрытия вкладки отправляет отметки по очереди со свежей версией смены", async () => {
  const {
    board,
    item: { assignment },
  } = fixture();
  const writes: (Edit & { revision: number })[] = [];
  const fake = vi.fn((_url: string, init: RequestInit) => {
    if (init.body) writes.push(JSON.parse(String(init.body)));
    return Promise.resolve(Response.json({ ...board, revision: 8 + writes.length }));
  });
  vi.stubGlobal("fetch", fake);
  const qc = new QueryClient();
  const open = () =>
    render(
      <QueryClientProvider client={qc}>
        <DriverDesk board={board} space="x" day="2026-12-28" />
      </QueryClientProvider>,
    );
  const tab = open();
  fireEvent(window, new Event("offline"));
  fireEvent.click(screen.getByRole("button", { name: "На месте" }));
  fireEvent.click(screen.getByRole("button", { name: "Начать разгрузку" }));
  expect(screen.getByText("В очереди · 2")).toBeVisible();
  expect(fake).not.toHaveBeenCalled();
  const stored = readQueue(key);
  expect(stored).toHaveLength(2);
  expect(JSON.stringify(localStorage)).not.toContain("Скрытый адрес");
  expect(JSON.stringify(localStorage)).not.toContain("37.62");
  tab.unmount();
  sessionStorage.clear();
  open();
  await waitFor(() => expect(writes).toHaveLength(2));
  expect(writes.map((w) => w.event?.id)).toEqual(stored.map((s) => s.event.id));
  expect(writes.map((e) => [e.action, e.assignment, e.event?.kind, e.revision])).toEqual([
    ["driverEvent", assignment, "arrived", 8],
    ["driverEvent", assignment, "unloading", 9],
  ]);
  await waitFor(() => expect(screen.queryByText(/В очереди/)).not.toBeInTheDocument());
  qc.clear();
});

it("повторяет запрос после потери ответа без второй записи события", async () => {
  const { board, item } = fixture();
  const qc = new QueryClient();
  appendEvent(key, item);
  let posts = 0;
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    if (init.body) {
      posts++;
      throw new TypeError("fetch failed");
    }
    return Response.json({ ...board, trips: board.trips.map((t) => ({ ...t, events: posts ? [item.event] : [] })) });
  });
  vi.stubGlobal("fetch", request);
  render(
    <QueryClientProvider client={qc}>
      <DriverDesk driverOnly board={board} space="x" day={day} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Повторить сейчас" }));
  await waitFor(() => expect(readQueue(key)).toHaveLength(0));
  expect(posts).toBe(1);
  expect(request.mock.calls.every(([url]) => url === `/api/driver/x/${day}`)).toBe(true);
  qc.clear();
});

it("продолжает отправку по второму рейсу при отзыве первого", async () => {
  const inactive = fixture();
  const { board, item } = fixture();
  appendEvent(key, inactive.item);
  appendEvent(key, item);
  const qc = new QueryClient();
  const writes: Edit[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      if (init.body) writes.push(JSON.parse(String(init.body)));
      return Response.json(board);
    }),
  );
  render(
    <QueryClientProvider client={qc}>
      <DriverDesk board={board} space="x" day={day} />
    </QueryClientProvider>,
  );
  await screen.findByText(/Изменились права/);
  await waitFor(() => expect(readQueue(key)).toEqual([inactive.item]));
  expect(writes.map((w) => w.event?.id)).toEqual([item.event.id]);
  fireEvent.click(screen.getByRole("button", { name: "Убрать первую отметку" }));
  expect(readQueue(key)).toHaveLength(1);
  fireEvent.click(await screen.findByRole("button", { name: "Удалить" }));
  expect(readQueue(key)).toHaveLength(0);
  qc.clear();
});

it("остаётся доступен разбор очереди после отзыва доступа", async () => {
  const { item } = fixture();
  appendEvent(key, item);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ status: 404, title: "Нет смены" }, { status: 404 })),
  );
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <DriverDesk driverOnly space="x" day={day} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/Нет доступа к рейсу/)).toBeVisible();
  expect(readQueue(key)).toEqual([item]);
  expect(screen.getByRole("button", { name: "Убрать первую отметку" })).toBeVisible();
  qc.clear();
});
