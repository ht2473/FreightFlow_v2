import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Link2 } from "lucide-react";
import { useState } from "react";
import { problemMessage } from "@/shared/api/client";
import { Button, Modal, Select, Skeleton, TextArea, TextField } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import { type Details, freshness, request, spaceOptions, useSpaces } from "./api";
import { emptyCard, localLink, viewSummary } from "./project";
import s from "./workspaces.module.css";

type Props = { link: string; notice?: string; close: () => void };

export function ShareView({ link, notice, close }: Props) {
  const qc = useQueryClient();
  const spaces = useSpaces();
  const [group, setGroup] = useState<string>();
  const [choice, setChoice] = useState<string>();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [manual, showManual] = useState(false);
  const options = spaceOptions((spaces.data ?? []).filter((row) => row.role !== "reader"));
  const space = group ? options.find((row) => row.id === group)?.id : options.length === 1 ? options[0]?.id : undefined;
  const details = useQuery({
    queryKey: ["workspaces", space],
    enabled: !!space,
    queryFn: ({ signal }) => request<Details>(space ?? "", signal),
    ...freshness,
  });
  const projects = (details.data?.projects ?? [])
    .filter((row) => row.role !== "reader")
    .map((row) => ({ id: row.id, label: row.name }));
  const project = choice
    ? projects.find((row) => row.id === choice)?.id
    : projects.length === 1
      ? projects[0]?.id
      : undefined;
  const save = useMutation({
    mutationFn: async (target: { space: string; project: string }) => {
      const card = { ...emptyCard("material"), title: title.trim(), body: description.trim(), link };
      await request(target.space + "/project/" + target.project, undefined, { project: { op: "create", card } });
      return target;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["workspaces"] }),
    onError: (error) => toast.error(problemMessage(error)),
  });
  const valid = !!localLink(link, location.origin);
  const error = spaces.isError ? spaces.error : details.error;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.origin + link);
      toast.success("Ссылка на вид скопирована");
    } catch {
      showManual(true);
    }
  };
  if (save.isSuccess)
    return (
      <Modal
        isOpen
        title="Вид передан на согласование"
        onOpenChange={close}
        description={title.trim()}
        actions={
          <>
            <Button onPress={close}>К карте</Button>
            <Link
              to="/workspaces"
              search={{ ...save.data, focus: "materials" }}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
              onClick={close}
            >
              Открыть проект
            </Link>
          </>
        }
      />
    );
  return (
    <Modal
      isOpen
      title="Добавить карту в проект"
      onOpenChange={() => {
        if (!save.isPending) close();
      }}
      actions={
        <>
          <Button isDisabled={save.isPending} onPress={close}>
            Отмена
          </Button>
          {space && project && (
            <Button
              variant="primary"
              isDisabled={!valid || !title.trim() || save.isPending || !spaces.isSuccess || !details.isSuccess}
              onPress={() => save.mutate({ space, project })}
            >
              На согласование
            </Button>
          )}
        </>
      }
    >
      <div className={s.stack}>
        <p className={s.quote}>{viewSummary(link)}</p>
        {notice && <p className={s.muted}>{notice}</p>}
        {!valid ? (
          <p role="alert">Не удалось сохранить параметры карты. Обновите страницу и повторите попытку.</p>
        ) : (
          <>
            <div className={s.row}>
              <Button size="sm" onPress={copy}>
                <Link2 size={15} aria-hidden />
                Скопировать ссылку
              </Button>
            </div>
            {manual && (
              <TextArea rows={2} label="Скопируйте ссылку вручную" isReadOnly value={location.origin + link} />
            )}
            <p className={s.muted}>
              Участники проекта увидят параметры карты. Для открытия ссылки нужен доступ к карте в FreightFlow.
            </p>
            {options.length > 0 && (
              <Select
                label="Рабочее пространство"
                value={space ?? null}
                options={options}
                isDisabled={save.isPending}
                onChange={(id) => {
                  setGroup(id);
                  setChoice(undefined);
                }}
              />
            )}
            {error ? (
              <div role="alert">
                {problemMessage(error)}{" "}
                <Button onPress={() => void (spaces.isError ? spaces : details).refetch()}>Повторить</Button>
              </div>
            ) : spaces.isPending || (space && details.isPending) ? (
              <Skeleton height={60} />
            ) : !options.length || (space && !projects.length) ? (
              <>
                <p>
                  {space
                    ? "Здесь нет проектов с правом редактирования."
                    : "Для публикации нужно пространство, где вы владелец или редактор."}
                </p>
                <Link
                  to="/workspaces"
                  search={{ space, resource: link }}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn"
                >
                  {space ? "Создать проект" : "Создать пространство"}
                </Link>
              </>
            ) : (
              space && (
                <Select
                  label="Проект"
                  value={project ?? null}
                  options={projects}
                  isDisabled={save.isPending}
                  onChange={setChoice}
                />
              )
            )}
            <TextField
              label="Название вида"
              maxLength={140}
              isRequired
              value={title}
              isReadOnly={save.isPending}
              onChange={setTitle}
            />
            <TextArea
              label="Комментарий для команды"
              rows={2}
              maxLength={2000}
              value={description}
              isReadOnly={save.isPending}
              onChange={setDescription}
            />
          </>
        )}
      </div>
    </Modal>
  );
}
