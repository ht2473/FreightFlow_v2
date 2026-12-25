import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Pencil } from "lucide-react";
import { useState } from "react";
import { useMe } from "@/shared/auth";
import { Button, IconButton, Modal, Select, TextField } from "./index";
import { toast } from "./toast";

export const materials = {
  facility: "Объект",
  scenario: "Сценарий",
  report: "Отчёт",
  route: "Маршрут",
  territory: "Территория",
  site: "Площадка",
};
type Source = { kind: keyof typeof materials; href: string; title: string; passport?: string };
export type Material = Source & { id: string; folder: string; note: string; updated: string };
type Change =
  | { action: "save"; item: Source & { id?: string; folder: string; note: string } }
  | { action: "remove"; id: string }
  | { action: "rename"; folder: string; name: string };

export function useResearch(enabled = true) {
  const qc = useQueryClient();
  const uid = useMe().data?.id;
  const queryKey = ["research", uid];
  const list = useQuery({
    queryKey,
    enabled: enabled && !!uid,
    queryFn: async ({ signal }): Promise<Material[]> => {
      const res = await fetch("/api/research", { signal, cache: "no-store" });
      if (!res.ok) throw Error("Не удалось загрузить подборки");
      return res.json();
    },
  });
  const change = useMutation({
    mutationFn: async (body: Change) => {
      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-FreightFlow-Action": "personal" },
        body: JSON.stringify(body),
      });
      if (!res.ok)
        throw Error(
          res.status === 422
            ? "Можно сохранить до 500 материалов. Удалите ненужные записи."
            : res.status === 409
              ? "Такой материал или подборка уже есть. Проверьте содержимое подборки."
              : res.status === 400
                ? "Проверьте название, заметку и ссылку на материал."
                : "Не удалось изменить подборку. Обновите список и повторите.",
        );
    },
    onSettled: () => qc.invalidateQueries({ queryKey }),
    onError: (e) => toast.error(e.message),
  });
  return { list, change };
}

export function SaveMaterial({ compact, existing, ...source }: Source & { compact?: boolean; existing?: Material }) {
  const [open, setOpen] = useState(false);
  const label = existing ? "Изменить запись" : "В подборку";
  return (
    <>
      {compact ? (
        <IconButton label={label} onPress={() => setOpen(true)}>
          {existing ? <Pencil size={15} /> : <Bookmark size={15} />}
        </IconButton>
      ) : (
        <Button size="sm" onPress={() => setOpen(true)}>
          <Bookmark size={14} aria-hidden />
          {label}
        </Button>
      )}
      {open && <Editor source={source} existing={existing} close={() => setOpen(false)} />}
    </>
  );
}
function Editor({ source, existing, close }: { source: Source; existing?: Material; close: () => void }) {
  const { list, change } = useResearch();
  const [folder, setFolder] = useState(existing?.folder ?? "Избранное");
  const [name, setName] = useState("");
  const [title, setTitle] = useState((existing?.title ?? source.title).slice(0, 200));
  const [note, setNote] = useState(existing?.note ?? "");
  const folders = Array.from(new Set(["Избранное", ...(list.data ?? []).map((row) => row.folder)]));
  const target = (folder || name).trim();
  return (
    <Modal
      isOpen
      title={existing ? "Изменить запись" : "Сохранить в подборку"}
      onOpenChange={(v) => {
        if (!v) close();
      }}
      actions={
        <>
          <Button onPress={close}>Отмена</Button>
          <Button
            variant="primary"
            isDisabled={!list.data || !target || !title.trim() || change.isPending}
            onPress={() =>
              change.mutate(
                {
                  action: "save",
                  item: { ...source, id: existing?.id, title: title.trim(), folder: target, note: note.trim() },
                },
                {
                  onSuccess: () => {
                    toast.success(`Сохранено в «${target}»`);
                    close();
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
      <div style={{ display: "grid", gap: 14 }}>
        {list.isError && <Button onPress={() => void list.refetch()}>Загрузить подборки ещё раз</Button>}
        <Select
          label="Личная подборка"
          value={folder || "+"}
          onChange={(v) => setFolder(v === "+" ? "" : v)}
          options={[...folders.map((id) => ({ id, label: id })), { id: "+", label: "Создать подборку…" }]}
        />
        {!folder && <TextField label="Название подборки" maxLength={80} value={name} onChange={setName} />}
        <TextField label={materials[source.kind]} value={title} maxLength={200} onChange={setTitle} />
        <TextField
          label="Заметка"
          value={note}
          maxLength={1000}
          onChange={setNote}
          description="Запись будет доступна только вам в разделе «Подборки»."
        />
      </div>
    </Modal>
  );
}
