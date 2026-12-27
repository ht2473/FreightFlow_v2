import { ArrowUpRight, Bookmark, Download, FolderPen } from "lucide-react";
import { useState } from "react";
import { dateTime } from "@/shared/format";
import { Badge, Button, EmptyState, Modal, PageHeader, Section, Select, TextField } from "@/shared/ui";
import { ConfirmDelete } from "@/shared/ui/ConfirmDelete";
import { type Material, materials, SaveMaterial, useResearch } from "@/shared/ui/SaveMaterial";
import s from "./research.module.css";

function download(rows: Material[]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "FreightFlow-research.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function ResearchPage() {
  const { list, change } = useResearch();
  const [folder, setFolder] = useState("");
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");
  const [rename, setRename] = useState<string | null>(null);
  const all = list.data ?? [];
  const folders = Array.from(new Set(all.map((row) => row.folder))).sort((a, b) => a.localeCompare(b, "ru"));
  const active = folders.includes(folder) ? folder : "";
  const filtered = all.filter(
    (row) =>
      (!active || row.folder === active) &&
      (!kind || row.kind === kind) &&
      [row.title, row.note, row.folder, row.passport].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <PageHeader
        title="Подборки"
        subtitle="Избранное, заметки и параметры расчётов видны только вам"
        illustration="research"
        actions={
          list.isPending || all.length > 0 ? (
            <Button size="sm" isDisabled={!filtered.length} onPress={() => download(filtered)}>
              <Download size={15} aria-hidden />
              Скачать выборку JSON
            </Button>
          ) : undefined
        }
      />
      <Section
        title={active || "Все материалы"}
        description={
          all.length
            ? `Показано ${filtered.length} из ${all.length} · Ссылки открываются с текущими правами доступа.`
            : undefined
        }
        actions={
          active && active !== "Избранное" ? (
            <Button size="sm" onPress={() => setRename(active)}>
              <FolderPen size={14} aria-hidden />
              Переименовать подборку
            </Button>
          ) : undefined
        }
      >
        {list.isPending ? (
          <p role="status">Загружаем подборки…</p>
        ) : list.isError ? (
          <Button onPress={() => void list.refetch()}>Не удалось загрузить подборки. Повторить</Button>
        ) : all.length === 0 ? (
          <EmptyState icon={<Bookmark size={20} />} title="Здесь появятся сохранённые материалы">
            Откройте <a href="/facilities">объект</a>, территорию, маршрут, сценарий или готовый отчёт и нажмите «В
            подборку». Выберите «Избранное» или создайте свою подборку.
          </EmptyState>
        ) : (
          <>
            <div className={s.filters}>
              <Select
                label="Подборка"
                value={active ? `f${active}` : "all"}
                onChange={(v) => setFolder(v === "all" ? "" : v.slice(1))}
                options={[{ id: "all", label: "Все подборки" }, ...folders.map((f) => ({ id: `f${f}`, label: f }))]}
              />
              <Select
                label="Тип материала"
                value={kind || "all"}
                onChange={(v) => setKind(v === "all" ? "" : v)}
                options={[
                  { id: "all", label: "Все типы" },
                  ...Object.entries(materials)
                    .filter(([id]) => all.some((row) => row.kind === id))
                    .map(([id, label]) => ({ id, label })),
                ]}
              />
              <TextField
                type="search"
                label="Поиск по материалам"
                value={query}
                onChange={setQuery}
                placeholder="Название, заметка или параметр"
              />
              <Button
                isDisabled={!active && !kind && !query}
                onPress={() => {
                  setFolder("");
                  setKind("");
                  setQuery("");
                }}
              >
                Сбросить
              </Button>
            </div>
            {!filtered.length && <p role="status">В этой выборке ничего нет. Измените условия поиска.</p>}
            {filtered.map((row) => (
              <article key={row.id} className={s.item}>
                <div className={s.content}>
                  <div className={s.meta}>
                    <Badge tone="info">{materials[row.kind]}</Badge>
                    <span>{row.folder}</span>
                    <span className="muted">{dateTime(row.updated)}</span>
                  </div>
                  <a href={row.href}>
                    {row.title} <ArrowUpRight size={14} aria-hidden />
                  </a>
                  {row.note && <p>{row.note}</p>}
                  {row.passport && (
                    <details>
                      <summary className="disclosure learn">
                        <span>Паспорт расчёта</span>
                        <span className="disclosure-state" aria-hidden="true" />
                      </summary>
                      <p>{row.passport}</p>
                    </details>
                  )}
                </div>
                <div className={s.buttons}>
                  <SaveMaterial
                    compact
                    existing={row}
                    kind={row.kind}
                    title={row.title}
                    href={row.href}
                    passport={row.passport}
                  />
                  <ConfirmDelete
                    label="Убрать из подборки"
                    description={`«${row.title}» исчезнет из подборки вместе с заметкой. Исходный материал сохранится.`}
                    pending={change.isPending}
                    onConfirm={() => change.mutate({ action: "remove", id: row.id })}
                  />
                </div>
              </article>
            ))}
          </>
        )}
      </Section>
      {rename !== null && (
        <Modal
          isOpen
          title="Переименовать подборку"
          onOpenChange={(v) => {
            if (!v) setRename(null);
          }}
          actions={
            <>
              <Button onPress={() => setRename(null)}>Отмена</Button>
              <Button
                variant="primary"
                isDisabled={
                  !active ||
                  !rename.trim() ||
                  folders.includes(rename.trim()) ||
                  rename.trim() === "+" ||
                  change.isPending
                }
                onPress={() =>
                  change.mutate(
                    { action: "rename", folder: active, name: rename.trim() },
                    {
                      onSuccess: () => {
                        setFolder(rename.trim());
                        setRename(null);
                      },
                    },
                  )
                }
              >
                Сохранить
              </Button>
            </>
          }
        >
          <TextField
            label="Название подборки"
            value={rename}
            onChange={setRename}
            maxLength={80}
            errorMessage={
              active !== rename.trim() && folders.includes(rename.trim()) ? "Такое название уже занято" : undefined
            }
          />
        </Modal>
      )}
    </>
  );
}
