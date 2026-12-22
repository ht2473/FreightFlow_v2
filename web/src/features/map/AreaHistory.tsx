import type { Polygon } from "geojson";
import { useState } from "react";
import { dateTime } from "@/shared/format";
import { useSavedItems } from "@/shared/savedItems";
import { Button, TextField } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import { Watch } from "../alerts/preset";
import { changes, savedArea, snapshot } from "./snapshots";

export const useAreas = () => useSavedItems("areas.v1", savedArea);
export function AreaHistory({
  polygon,
  areas,
  onOpen,
}: {
  polygon: Polygon;
  areas: ReturnType<typeof useAreas>;
  onOpen: (id: string) => void;
}) {
  const ring = polygon.coordinates[0] ?? [];
  const stored = areas.items.find((v) => JSON.stringify(v.ring) === JSON.stringify(ring));
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ at: string; diff: ReturnType<typeof changes> }>();
  const [remove, setRemove] = useState(false);
  async function capture() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fetch("/map/snapshot", {
        method: "POST",
        headers: { "X-FreightFlow-Action": "snapshot", "Content-Type": "application/json" },
        body: JSON.stringify(ring),
      });
      if (!r.ok) throw Error();
      const data = snapshot.safeParse(await r.json());
      if (!data.success) {
        toast.error("Уточните контур. В одной области можно сравнить до 5 000 записей.");
        return;
      }
      if (stored) {
        setResult({ at: data.data.at, diff: changes(stored.snapshot.items, data.data.items) });
        return;
      }
      const item = savedArea.parse({ name: name.trim(), ring, id: crypto.randomUUID(), snapshot: data.data });
      if (areas.write((items) => [item, ...items])) toast.success("Область доступна в меню карты");
    } catch {
      toast.error("Не удалось получить снимок реестра. Повторите попытку.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
      {stored ? (
        <>
          <strong>{stored.name}</strong>
          <small>Сохранено {dateTime(stored.snapshot.at)} · в этом браузере</small>
          <Button size="sm" isDisabled={busy} onPress={() => void capture()}>
            Сравнить с текущими данными
          </Button>
          {result && (
            <details open className="explanation">
              <summary className="disclosure">
                {dateTime(result.at)} · различий {result.diff.length}
              </summary>
              <p>Пропуск в новой выборке не подтверждает удаление.</p>
              {result.diff.map(({ v, kind, was }) => (
                <p key={v.key}>
                  <strong>
                    {kind} · {v.key.startsWith("f:") ? "Объект" : "Ограничение"}
                  </strong>
                  <br />
                  {v.key.startsWith("f:") && kind !== "Нет в выборке" ? (
                    <Button size="sm" onPress={() => onOpen(v.key.slice(2))}>
                      {v.label}
                    </Button>
                  ) : (
                    v.label
                  )}{" "}
                  ·{" "}
                  {was && (
                    <>
                      {" "}
                      {was.label} {was.value} →{" "}
                    </>
                  )}
                  {v.value}
                </p>
              ))}
            </details>
          )}
          {remove ? (
            <>
              <small>Удалить контур и снимок «{stored.name}» из этого браузера?</small>
              <Button
                size="sm"
                onPress={() => {
                  if (areas.write((items) => items.filter((x) => x.id !== stored.id))) {
                    setRemove(false);
                    setResult(undefined);
                  }
                }}
              >
                Удалить
              </Button>
              <Button size="sm" onPress={() => setRemove(false)}>
                Отмена
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" onPress={() => setRemove(true)}>
              Удалить область
            </Button>
          )}
        </>
      ) : (
        <details className="explanation">
          <summary className="disclosure">Сохранить для сравнения</summary>
          <TextField label="Название области" value={name} onChange={setName} maxLength={70} />
          <p>Контур и текущая выборка сохранятся в этом браузере.</p>
          <Button size="sm" isDisabled={!name.trim() || busy} onPress={() => void capture()}>
            Сохранить область
          </Button>
        </details>
      )}
      <Watch scope="area" name={stored?.name ?? (name.trim() || "Изменения в области")} coords={ring} />
    </div>
  );
}
