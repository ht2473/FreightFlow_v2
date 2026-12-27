import { useState } from "react";
import { dateTime } from "@/shared/format";
import { changed, fields, type RecordState, useRegistry } from "@/shared/registry";
export function Versions({ id }: { id: string }) {
  const [show, setShow] = useState(false);
  const history = useRegistry<{ at: string; state: RecordState | null }[]>("history?id=" + id, show);
  return (
    <details onToggle={(e) => setShow(e.currentTarget.open)}>
      <summary>История характеристик</summary>
      {history.isError
        ? "Не удалось получить историю"
        : history.isPending
          ? "Загрузка…"
          : history.data.map(({ at, state }, i, list) => {
              const prior = list[i + 1]?.state;
              return (
                <div key={at}>
                  <strong>{dateTime(at)}</strong>
                  {!state ? (
                    " · Удалён"
                  ) : !prior ? (
                    " · Первая запись"
                  ) : (
                    <ul>
                      {changed(prior, state).map((field) => (
                        <li key={field}>
                          {fields[field]} · {prior[field] ?? "—"} → {state[field] ?? "—"}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
    </details>
  );
}
