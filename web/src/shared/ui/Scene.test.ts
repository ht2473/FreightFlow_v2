import { expect, it } from "vitest";

it("у каждого места с иллюстрацией свой сюжет", () => {
  const pages = import.meta.glob("../../features/**/*.tsx", {
    query: "?raw",
    eager: true,
    import: "default",
  }) as Record<string, string>;
  const used = new Map<string, string>();
  for (const [page, markup] of Object.entries(pages)) {
    for (const [, value] of markup.matchAll(/\billustration=("[^"]+"|\{[^}]+\})/g)) {
      for (const [name] of (value ?? "").replace(/===?\s*"\w+"/g, "").matchAll(/"\w+"/g)) {
        expect(
          used.get(name),
          `${name} уже используется в ${used.get(name)}. Проверьте сюжет для ${page}.`,
        ).toBeUndefined();
        used.set(name, page);
      }
    }
  }
  expect(used.size).toBeGreaterThan(0);
});
