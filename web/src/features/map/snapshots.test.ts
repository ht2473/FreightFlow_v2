import { expect, it } from "vitest";
import { changes, snapshot } from "./snapshots";

it("сравнивает реестр и ограничения без вывода об удалении", () => {
  const a = { key: "f:a", label: "Терминал", value: "1" },
    b = { key: "r:44:maxheight:1", label: "Мост", value: "4" };
  const diff = changes(
    [a, b],
    [
      { ...b, value: "3.5" },
      { ...a, key: "f:c" },
    ],
  );
  expect(diff.map((x) => x.kind)).toEqual(["Новая запись", "Изменено", "Нет в выборке"]);
  expect(diff[1]?.was?.value).toBe("4");
  expect(changes([a, b], [b, a])).toEqual([]);
  expect(snapshot.safeParse({ valid: false, at: "", items: [] }).success).toBe(false);
});
