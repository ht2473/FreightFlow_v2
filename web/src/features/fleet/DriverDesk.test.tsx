import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DriverDesk } from "./DriverDesk";
import type { Board, Edit } from "./dispatch";

vi.mock("@/shared/auth", () => ({ useMe: () => ({ data: { id: "user" } }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it("принимает отметки при потере связи и отправляет их по очереди со свежей версией смены", async () => {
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
  const writes: (Edit & { revision: number })[] = [];
  const fake = vi.fn((_url: string, init: RequestInit) => {
    if (init.body) writes.push(JSON.parse(String(init.body)));
    return Promise.resolve(Response.json({ ...board, revision: 8 + writes.length }));
  });
  vi.stubGlobal("fetch", fake);
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <DriverDesk board={board} space="x" day="2026-12-28" />
    </QueryClientProvider>,
  );
  fireEvent(window, new Event("offline"));
  fireEvent.click(screen.getByRole("button", { name: "На месте" }));
  fireEvent.click(screen.getByRole("button", { name: "Начать разгрузку" }));
  expect(screen.getByText("В очереди · 2")).toBeVisible();
  expect(fake).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("ff-driver:1:user:x:2026-12-28")).not.toContain("Скрытый адрес");
  fireEvent(window, new Event("online"));
  await waitFor(() => expect(writes).toHaveLength(2));
  expect(writes.map((e) => [e.action, e.assignment, e.event?.kind, e.revision])).toEqual([
    ["driverEvent", assignment, "arrived", 8],
    ["driverEvent", assignment, "unloading", 9],
  ]);
  await waitFor(() => expect(screen.queryByText(/В очереди/)).not.toBeInTheDocument());
  qc.clear();
});
