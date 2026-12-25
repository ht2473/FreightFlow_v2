import { describe, expect, it } from "vitest";
import { currentSpace, endpoint, organizationOptions, type Space, spaceOptions } from "./api";
import { workspaceSearch } from "./search";

describe("Рабочие пространства", () => {
  it("различает создание организации и пространства внутри неё", () => {
    expect(endpoint({ action: "create", name: "Проект", organizationId: "org" })).toEqual({
      path: "",
      data: { name: "Проект", organizationId: "org" },
    });
    expect(endpoint({ action: "create", name: "Проект", organization: "Новая" })).toEqual({
      path: "",
      data: { name: "Проект", organization: "Новая" },
    });
  });
  it("ссылки принимают только идентификаторы", () => {
    const space = "01a1e370-6df3-72e0-8d75-f6495d6e3131";
    expect(workspaceSearch.parse({ space, facility: "../reports", other: 1 })).toEqual({ space });
    expect(workspaceSearch.parse({ space, facility: space })).toEqual({ space, facility: space });
  });
  it("не передаёт роль, почту и текст комментария в URL", () => {
    expect(endpoint({ space: "first", action: "comment", target: "facility", body: "Пометка" })).toEqual({
      path: "first/comment/facility",
      data: { body: "Пометка" },
    });
    expect(endpoint({ space: "first", action: "add_member", role: "editor", email: "a@example.org" })).toEqual({
      path: "first/add_member",
      data: { role: "editor", email: "a@example.org" },
    });
    expect(endpoint({ space: "first", action: "unpublish", target: "pub" })).toEqual({
      path: "first/unpublish/pub",
      data: {},
    });
  });
  it("создать пространство можно только в своих организациях", () => {
    const owned: Space = {
      owner: "Имя",
      id: "a",
      organizationId: "1",
      organization: "Север",
      name: "Работы",
      role: "owner",
    };
    const spaces: Space[] = [
      owned,
      { ...owned, id: "b", name: "Проекты" },
      { ...owned, id: "c", role: "editor", organization: "Юг", organizationId: "2" },
    ];
    expect(organizationOptions(spaces)).toEqual([{ id: "1", label: "Север" }]);
    expect(spaceOptions(spaces)).toHaveLength(3);
    const search = { facility: "item" };
    expect(currentSpace(spaces, search)).toBeUndefined();
    expect(currentSpace(spaces, search, "c")?.id).toBe("c");
    expect(currentSpace(spaces, { ...search, space: "deleted" }, "c")).toBeUndefined();
    expect(currentSpace([owned], search)).toBe(owned);
    const sameName = spaceOptions([owned, { ...owned, id: "d" }]);
    expect(sameName[0]?.label).not.toEqual(sameName[1]?.label);
  });
});
