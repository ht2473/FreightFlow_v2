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
import { type Board, type Operation, type Submit, uploadData } from "./project";
import s from "./workspaces.module.css";

type Props = { details: Details; space: Space; userId: string };
const sections: Record<string, string> = {
  tasks: "Доска",
  calendar: "Календарь",
  materials: "Согласование",
  chat: "Обсуждение",
  activity: "Активность",
  team: "Команда",
  archive: "Архив",
};
export function Projects(props: Props) {
  const { space, details } = props;
  const [name, setName] = useState("");
  const [creating, create] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const { project, resource, focus, thread, shift, fleetRevision } = useSearch({ from: "/workspaces" });
  const change = useChange();
  if (project)
    return <OpenProject key={project + (focus ?? "") + (thread ?? "")} {...props} id={project} resource={resource} />;
  const projects = details.projects.filter(
    (p) =>
      (filter === "all" || p.role === filter) &&
      p.name.toLocaleLowerCase("ru").includes(search.trim().toLocaleLowerCase("ru")),
  );
  return (
    <Section
      title={`Проекты · ${details.projects.length}`}
      description={
        shift
          ? `Выберите проект для согласования смены ${shift.split("-").reverse().join(".")}.`
          : resource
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
      <div className={s.stack}>
        {details.projects.length > 1 && (
          <div className={s.controls}>
            <div className={s.selector}>
              <TextField type="search" value={search} label="Поиск проектов" onChange={setSearch} />
            </div>
            <div className={s.selector}>
              <Select
                label="Моя роль"
                value={filter}
                onChange={setFilter}
                options={[
                  { id: "all", label: "Все роли" },
                  ...Object.entries(roles).map(([id, label]) => ({ id, label })),
                ]}
              />
            </div>
          </div>
        )}
        {details.projects.length > 0 && projects.length === 0 && (
          <p role="status">Проекты по этому запросу не найдены.</p>
        )}
        <div className={s.projects}>
          {projects.map((p) =>
            (resource || shift) && p.role === "reader" ? (
              <span key={p.id} className={s.tile}>
                {p.name} · Только чтение
              </span>
            ) : (
              <Link
                className={s.tile}
                key={p.id}
                to="/workspaces"
                search={{ space: space.id, project: p.id, resource, shift, fleetRevision }}
              >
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
                        setSearch("");
                        setFilter("all");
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
  const { shift } = useSearch({ from: "/workspaces" });
  const [section, visit] = useState("");
  const [person, setPerson] = useState("");
  const key = ["workspaces", space.id, "project", id];
  const query = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const previous = qc.getQueryData<Board>(key);
      const data = await request<Board>(previous ? `${path}?since=${previous.sequence}` : path, signal);
      return data.unchanged && previous
        ? { ...previous, project: data.project, members: data.members, fleet: data.fleet }
        : data;
    },
    ...freshness,
    refetchInterval: 15000,
  });
  useQuery({
    queryKey: ["presence", space.id, id, section],
    queryFn: ({ signal }) => request(post, signal, { project: { op: "visit", value: section } }),
    ...freshness,
    refetchInterval: 30000,
    enabled: query.isSuccess && Boolean(section),
  });
  const change = useMutation({
    mutationFn: async (project: Operation) =>
      project.upload
        ? request(`${space.id}/message/${id}`, undefined, {
            project: { ...project, upload: await uploadData(project.upload) },
          })
        : request(post, undefined, { project }),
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
  const visible = (board.project.role === "owner" ? details.members : participants).filter((m) =>
    m.name.toLocaleLowerCase("ru").includes(person.trim().toLocaleLowerCase("ru")),
  );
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
      <div className={s.selector}>
        <TextField label="Поиск участников проекта" value={person} onChange={setPerson} type="search" />
      </div>
      {!visible.length && <p role="status">Участники не найдены.</p>}
      <ul className={s.list}>
        {visible.map((m) => {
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
                  {member?.online && member.section && sections[member.section] && " · " + sections[member.section]}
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
        visit={visit}
        resource={resource}
        dismissResource={() => {
          if (resource || shift) void navigate({ search: { space: space.id, project: id }, replace: true });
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
