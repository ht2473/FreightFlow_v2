import { z } from "zod";
import { vertex } from "@/shared/savedItems";

const entry = z.object({ key: z.string(), label: z.string(), value: z.string() });
export const snapshot = z.object({ valid: z.literal(true), at: z.string(), items: z.array(entry).max(5000) });
export const savedArea = z.object({
  id: z.string(),
  name: z.string().min(1).max(70),
  ring: z.array(vertex).min(4).max(2000),
  snapshot,
});
type Item = z.infer<typeof entry>;
export function changes(a: Item[], b: Item[]) {
  const old = new Map(a.map((v) => [v.key, v])),
    current = new Map(b.map((v) => [v.key, v]));
  return [
    ...b.filter((v) => !old.has(v.key)).map((v) => ({ kind: "Новая запись", v, was: undefined })),
    ...b
      .filter((v) => old.has(v.key) && (old.get(v.key)?.value !== v.value || old.get(v.key)?.label !== v.label))
      .map((v) => ({ kind: "Изменено", v, was: old.get(v.key) })),
    ...a.filter((v) => !current.has(v.key)).map((v) => ({ kind: "Нет в выборке", v, was: undefined })),
  ];
}
