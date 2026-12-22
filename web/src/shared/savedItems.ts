import { useState } from "react";
import { z } from "zod";
import { useMe } from "./auth";
import { toast } from "./ui/toast";

export const vertex = z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]);
export function useSavedItems<T>(collection: string, schema: z.ZodType<T>) {
  const user = useMe().data?.id;
  const key = `ff.${collection}.${user}`;

  const read = () => {
    try {
      return z
        .array(schema)
        .max(20)
        .parse(JSON.parse(localStorage.getItem(key) ?? "[]"));
    } catch {
      return null;
    }
  };
  const [cache, setCache] = useState(() => ({ key, items: read() }));
  const items = cache.key === key ? cache.items : read();
  function write(change: (items: T[]) => T[]) {
    const before = read();
    if (!user || !before) {
      toast.error("Не удалось открыть сохранённые записи браузера.");
      return false;
    }
    const next = change(before);
    if (next.length > 20) {
      toast.error("Сохранено 20 записей. Удалите ненужную запись.");
      return false;
    }
    try {
      const json = JSON.stringify(z.array(schema).parse(next));
      localStorage.setItem(key, json);
      setCache({ key, items: next });
      return true;
    } catch {
      toast.error("Не удалось сохранить запись. Проверьте свободное место в браузере.");
      return false;
    }
  }
  return { items: items ?? [], write };
}
