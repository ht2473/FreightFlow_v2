import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft, ChevronRight, FolderKanban, Plus, Users } from "lucide-react";
import { useState } from "react";
import { problemMessage } from "@/shared/api/client";
import { Button, Modal, Section, Select, Skeleton, TextField } from "@/shared/ui";
import { ConfirmDelete } from "@/shared/ui/ConfirmDelete";
import { toast } from "@/shared/ui/toast";
import { type Details, freshness, request, roles, type Space, useChange } from "./api";
import { ProjectContent } from "./ProjectContent";
import type { Board, Operation, Submit } from "./project";
import s from "./workspaces.module.css";

type Props = { details: Details; space: Space; userId: string };
export function Projects(props: Props) {
  const { space, details } = props;
  const [name, setName] = useState("");
  const [creating, create] = useState(false);
  const { project, resource } = useSearch({ from: "/workspaces" });
  const change = useChange();
  if (project) return <OpenProject key={project} {...props} id={project} resource={resource} />;
  return (
    <Section
      title={`Проекты · ${details.projects.length}`}
      description={
        resource
          ? "Выберите проект, чтобы передать ссылку на согласование."
          : "В проекте можно распределить задачи, обсудить карту и согласовать материалы."
      }
      actions={
        space.role !== "reader" && (
          <Button size="sm" onPress={() => create(true)}>
            <Plus size={15} aria-hidden />
            Новый проект
          </Button>
        )
      }
    >
      <div className={s.projects}>
        {details.projects.map((p) =>
          resource && p.role === "reader" ? (
            <span key={p.id} className={s.tile}>
              {p.name} · Только чтение
            </span>
          ) : (
            <Link className={s.tile} key={p.id} to="/workspaces" search={{ space: space.id, project: p.id, resource }}>
              <FolderKanban size={20} aria-hidden />
              <span className={s.content}>
                {p.name}
                <span className={s.role}>{roles[p.role]}</span>
              </span>
              <ChevronRight size={16} aria-hidden />
            </Link>
          ),
        )}
      </div>
      {creating && (
        <Modal
          isOpen
          title="Новый проект"
          description="По умолчанию проект доступен всем участникам пространства. Владелец может изменить доступ во вкладке «Команда»."
          onOpenChange={create}
          actions={
            <>
              <Button onPress={() => create(false)}>Отмена</Button>
              <Button
                variant="primary"
                isDisabled={!name.trim() || change.isPending}
                onPress={() =>
                  change.mutate(
                    { space: space.id, action: "create_project", name },
                    {
                      onSuccess: () => {
                        setName("");
                        create(false);
                      },
                    },
                  )
                }
              >
                Создать
              </Button>
            </>
          }
        >
          <TextField label="Название проекта" value={name} onChange={setName} maxLength={100} isRequired />
        </Modal>
      )}
    </Section>
  );
}
function OpenProject({ userId, details, space, id, resource }: Props & { id: string; resource?: string }) {
  const qc = useQueryClient();
  const [name, rename] = useState<string>();
  const navigate = useNavigate({ from: "/workspaces" });
  const path = `${space.id}/projects/${id}`;
  const post = `${space.id}/project/${id}`;
  const query = useQuery({
    queryKey: ["workspaces", space.id, "project", id],
    queryFn: ({ signal }) => request<Board>(path, signal),
    ...freshness,
    refetchInterval: 15000,
  });
  useQuery({
    queryKey: ["presence", space.id, id],
    queryFn: ({ signal }) => request(post, signal, { project: { op: "visit" } }),
    ...freshness,
    refetchInterval: 30000,
    enabled: query.isSuccess,
  });
  const change = useMutation({
    mutationFn: (project: Operation) => request(post, undefined, { project }),
    onSuccess: async (_, op) => {
      if (op.op === "delete") {
        await navigate({ search: { space: space.id }, replace: true });
      }
      await qc.invalidateQueries({ queryKey: ["workspaces", space.id] });
    },
    onError: (err) => {
      toast.error(problemMessage(err));
      void query.refetch();
    },
  });
  const submit: Submit = (op, done) => change.mutate(op, { onSuccess: () => done?.() });
  const back = (
    <Link className="btn btn-sm" to="/workspaces" search={{ space: space.id }}>
      <ArrowLeft size={15} aria-hidden />
      Все проекты
    </Link>
  );
  if (query.isError)
    return (
      <Section title="Проект недоступен" actions={back}>
        <p role="alert">{problemMessage(query.error)}</p>
      </Section>
    );
  if (!query.data) return <Skeleton height={160} />;
  const board = query.data;
  const participants = details.members.filter((m) => board.members.some((a) => a.id === m.id));
  const online = participants.filter((m) => board.members.some((a) => a.id === m.id && a.online) || m.id === userId);
  const team = (
    <div className={s.stack}>
      <div className={s.row}>
        <Users size={18} aria-hidden />
        Участники видны в сети, пока у них открыт этот проект. Статус обновляется в течение минуты.
      </div>
      <div className={s.selector}>
        <Select
          label="Мои уведомления в этом проекте"
          value={board.project.subscription}
          onChange={(value) => submit({ op: "subscribe", value })}
          isDisabled={change.isPending}
          options={[
            { id: "all", label: "Все изменения" },
            { id: "direct", label: "Задачи, упоминания, ответы и запросы" },
            { id: "off", label: "Выключены" },
          ]}
        />
      </div>
      <p className={s.muted}>
        Состав команды меняется на странице пространства. Права проекта могут только ограничить роль участника. Доступ к
        публикациям пространства настраивается отдельно.
      </p>
      <ul className={s.list}>
        {(board.project.role === "owner" ? details.members : participants).map((m) => {
          const member = board.members.find((a) => a.id === m.id);
          return (
            <li key={m.id} className={s.item}>
              <div className={s.content}>
                <strong>
                  {m.name}
                  {userId === m.id ? " (вы)" : ""}
                </strong>
                <p className={s.muted}>
                  {roles[m.role]}
                  {member?.online || m.id === userId ? " · В сети" : ""}
                </p>
              </div>
              {board.project.role === "owner" && m.role !== "owner" && (
                <div className={s.selector}>
                  <Select
                    label={`Доступ для ${m.name}`}
                    options={[
                      { id: "inherit", label: "Как в пространстве" },
                      { id: "reader", label: "Только чтение" },
                      { id: "none", label: "Нет доступа" },
                    ]}
                    isDisabled={change.isPending}
                    value={member?.access ?? "none"}
                    onChange={(value) => submit({ op: "access", id: m.id, value })}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {board.project.role === "owner" && (
        <div className={s.row}>
          <Button size="sm" onPress={() => rename(board.project.name)}>
            Переименовать проект
          </Button>
          <ConfirmDelete
            withText
            pending={change.isPending}
            label="Удалить проект"
            description={`Задачи, сообщения и история «${board.project.name}» будут удалены без возможности восстановления. Публикации пространства сохранятся.`}
            onConfirm={() => submit({ op: "delete" })}
          />
          {name !== undefined && (
            <Modal
              isOpen
              title="Название проекта"
              onOpenChange={() => rename(undefined)}
              actions={
                <Button
                  variant="primary"
                  isDisabled={change.isPending || !name.trim() || name.trim() === board.project.name}
                  onPress={() => submit({ op: "rename", value: name }, () => rename(undefined))}
                >
                  Сохранить
                </Button>
              }
            >
              <TextField label="Название" maxLength={100} isRequired value={name} onChange={rename} />
            </Modal>
          )}
        </div>
      )}
    </div>
  );
  return (
    <Section
      title={board.project.name}
      actions={back}
      description={`${roles[board.project.role]} · В сети ${online.length} из ${participants.length}`}
    >
      <ProjectContent
        resource={resource}
        dismissResource={() => {
          if (resource) void navigate({ search: { space: space.id, project: id }, replace: true });
        }}
        space={space}
        path={path}
        userId={userId}
        board={board}
        members={participants}
        publications={details.publications}
        team={team}
        submit={submit}
        pending={change.isPending}
      />
    </Section>
  );
}
