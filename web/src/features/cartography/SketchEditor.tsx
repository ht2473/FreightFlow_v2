import { Download, Pencil, Undo2 } from "lucide-react";
import { useState } from "react";
import { Button, Select, TextField } from "@/shared/ui";
import s from "./atlas.module.css";
import { type Draft, downloadLayer, editVertices, geometryProblem, kinds, type Sketch, shapeFeature } from "./sketch";

export function SketchEditor({
  draft,
  setDraft,
  shapes,
  setShapes,
  disabled,
  mapReady,
}: {
  draft?: Draft;
  setDraft: (d?: Draft) => void;
  shapes: Sketch[];
  setShapes: (l: Sketch[]) => void;
  disabled: boolean;
  mapReady: boolean;
}) {
  const [chosen, pick] = useState(0);
  const index = Math.min(chosen, shapes.length - 1);
  const selected = shapes[index];
  if (!draft)
    return (
      <div className={s.controls}>
        <Button
          size="sm"
          isDisabled={disabled || !mapReady || shapes.length >= 50}
          onPress={() => setDraft({ name: "", kind: "Polygon", vertices: [] })}
        >
          <Pencil size={15} />
          Нарисовать
        </Button>
        {selected && (
          <>
            <Select
              label="Мои объекты"
              value={String(index)}
              onChange={(v) => pick(Number(v))}
              options={shapes.map((o, i) => ({ id: String(i), label: `${i + 1}. ${o.name}` }))}
            />
            <Button size="sm" isDisabled={disabled || !mapReady} onPress={() => setDraft({ ...selected, index })}>
              Изменить
            </Button>
            <Button
              size="sm"
              onPress={() => downloadLayer({ type: "FeatureCollection", features: shapes.map(shapeFeature) })}
            >
              <Download size={15} />
              Мои объекты GeoJSON
            </Button>
          </>
        )}
      </div>
    );
  const d = draft;
  const problem = geometryProblem(d);
  function save() {
    if (!d.name.trim() || problem) return;
    const shape: Sketch = { kind: d.kind, name: d.name.trim(), vertices: d.vertices };
    if (d.index === undefined) {
      setShapes([...shapes, shape]);
      pick(shapes.length);
    } else setShapes(shapes.map((old, i) => (i === d.index ? shape : old)));
    setDraft();
  }
  return (
    <div className={s.edit}>
      <div className={s.controls}>
        <Select
          label="Геометрия"
          isDisabled={!!d.vertices.length}
          value={d.kind}
          options={Object.entries(kinds).map(([id, label]) => ({ id, label }))}
          onChange={(v) => setDraft({ ...d, kind: v as Sketch["kind"], undo: [] })}
        />
        <TextField
          label="Название объекта"
          value={d.name}
          maxLength={100}
          onChange={(name) => setDraft({ ...d, name })}
        />
        {!!d.vertices.length && d.kind !== "Point" && (
          <Select
            label="Действие на карте"
            value={String(d.move ?? -1)}
            options={[
              { id: "-1", label: "Добавить вершину" },
              ...d.vertices.map((_, i) => ({ id: String(i), label: `Переместить № ${i + 1}` })),
            ]}
            onChange={(v) => setDraft({ ...d, move: v === "-1" ? undefined : Number(v) })}
          />
        )}
      </div>
      <div className={s.controls}>
        <Button size="sm" variant="primary" isDisabled={!!problem || !d.name.trim()} onPress={save}>
          Сохранить в слой
        </Button>
        <Button
          size="sm"
          isDisabled={!d.undo?.length}
          onPress={() =>
            setDraft({ ...d, vertices: d.undo?.at(-1) ?? [], undo: d.undo?.slice(0, -1), move: undefined })
          }
        >
          <Undo2 size={15} />
          Шаг назад
        </Button>
        {d.move !== undefined && (
          <Button
            size="sm"
            onPress={() =>
              setDraft(
                editVertices(
                  d,
                  d.vertices.filter((_, i) => i !== d.move),
                ),
              )
            }
          >
            Удалить вершину
          </Button>
        )}
        {d.index !== undefined && (
          <Button
            size="sm"
            onPress={() => {
              if (window.confirm("Удалить объект из слоя?")) {
                setShapes(shapes.filter((_, i) => i !== d.index));
                setDraft();
              }
            }}
          >
            Удалить объект
          </Button>
        )}
        <Button size="sm" onPress={() => setDraft()}>
          Отмена
        </Button>
      </div>
      <p role="status" className={s.hint}>
        {d.move !== undefined
          ? "Нажмите на новое положение выделенной вершины."
          : d.kind === "Point"
            ? "Нажмите на карту."
            : "Выберите вершины на карте. Контур полигона замыкается автоматически."}{" "}
        {d.vertices.length} из 250 · {problem || "Объект останется в этой вкладке. Для переноса скачайте GeoJSON."}
      </p>
    </div>
  );
}
