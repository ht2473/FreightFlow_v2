import { describe, expect, it } from "vitest";
import { emptyCard, localLink, monthGrid, type Revision, visibleTasks } from "./project";
import { workspaceSearch } from "./search";

describe("Доска проекта", () => {
  it("календарь начинается с понедельника и учитывает високосный год", () => {
    const days = monthGrid("2028-02");
    expect(days[1]).toBe("2028-02-01");
    expect(days.at(-1)).toBe("2028-02-29");
    expect(monthGrid("2027-02")[0]).toBe("2027-02-01");
  });
  it("ссылки карты и маршрута открываются только на своём сайте", () => {
    const origin = "https://freightflow.ru";
    for (const raw of ["/map?c=37,55", "/network?trip=ff"]) {
      expect(localLink(origin + raw, origin)).toBe(raw);
      expect(workspaceSearch.parse({ resource: raw }).resource).toBe(raw);
    }
    for (const raw of ["https://example.org/map?l=x", "/api", "//example.org/network?trip=t", "/network?name=x"]) {
      expect(localLink(raw, origin)).toBe("");
    }
  });
  it("на доске сначала срочные задачи, без архива и чужих назначений", () => {
    const item: Revision = {
      id: "one",
      action: "create",
      author: "Имя",
      reason: "",
      time: "",
      version: 1,
      card: { ...emptyCard("task"), assignee: "abc", title: "Склад" },
    };
    const next: Revision = { ...item, id: "two", card: { ...item.card, priority: "high" } };
    const rows = visibleTasks(
      [
        item,
        next,
        { ...item, card: { ...item.card, status: "archived" } },
        { ...item, card: { ...item.card, assignee: "other" } },
      ],
      "abc",
      "СКЛ",
    );
    expect(rows.map((r) => r.id)).toEqual(["two", "one"]);
  });
});
