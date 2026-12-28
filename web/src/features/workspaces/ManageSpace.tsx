import { LogOut, Pencil, Settings2, UserPlus } from "lucide-react";
import { useState } from "react";
import { initials } from "@/shared/auth";
import { Button, Modal, Section, Select, TextField } from "@/shared/ui";
import { ConfirmDelete } from "@/shared/ui/ConfirmDelete";
import { toast } from "@/shared/ui/toast";
import { type Change, type Member, organizationOptions, roles, type Space, useChange } from "./api";
import s from "./workspaces.module.css";

export function CreateSpace({
  spaces,
  created,
  close,
}: {
  spaces: Space[];
  created: (space: string) => void;
  close: () => void;
}) {
  const options = organizationOptions(spaces);
  const [org, select] = useState(options[0]?.id ?? "new");
  const [organization, setOrg] = useState("");
  const [name, setName] = useState("");
  const change = useChange();
  return (
    <Modal
      isOpen
      onOpenChange={close}
      title="Новое пространство"
      description="У каждого пространства свой список участников. После создания вы сможете добавить коллег."
      actions={
        <>
          <Button onPress={close}>Отмена</Button>
          <Button
            variant="primary"
            isDisabled={change.isPending || !name.trim() || (org === "new" && !organization.trim())}
            onPress={() => {
              change.mutate(
                { action: "create", name, ...(org === "new" ? { organization } : { organizationId: org }) },
                {
                  onSuccess: ({ space }) => {
                    close();
                    created(space);
                  },
                },
              );
            }}
          >
            Создать
          </Button>
        </>
      }
    >
      <div className={s.stack}>
        {options.length > 0 && (
          <Select
            label="Организация"
            value={org}
            options={[...options, { id: "new", label: "Новая организация" }]}
            onChange={select}
          />
        )}
        {org === "new" && (
          <TextField label="Название организации" isRequired maxLength={100} value={organization} onChange={setOrg} />
        )}
        <TextField label="Название пространства" isRequired maxLength={100} value={name} onChange={setName} />
      </div>
    </Modal>
  );
}

const memberRoles = [
  { id: "editor", label: roles.editor },
  { id: "reader", label: roles.reader },
];
type Task = { action: "add_member" | "rename" | "rename_org" } | { action: "change_role"; member: Member };
const headings = {
  rename: "Название пространства",
  rename_org: "Название организации",
  add_member: "Добавить участника",
  change_role: "Изменить роль",
};

function SettingsModal({ task, space, close }: { task: Task; space: Space; close: () => void }) {
  const initial = task.action === "rename_org" ? space.organization : space.name;
  const [name, setName] = useState(initial);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>(task.action === "change_role" ? task.member.role : "reader");
  const change = useChange();
  const { action } = task;
  const adding = action === "add_member";
  const editing = task.action === "change_role";
  const valid = adding
    ? /^[^\s@]+@[^\s@]+$/u.test(email.trim())
    : editing
      ? role !== task.member.role
      : name.trim() && name.trim() !== initial;
  function submit() {
    let input: Change;
    if (task.action === "change_role") input = { action: task.action, space: space.id, target: task.member.id, role };
    else if (task.action === "add_member") input = { action: task.action, space: space.id, email, role };
    else input = { action: task.action, space: space.id, name };
    change.mutate(input, {
      onSuccess: () => {
        toast.success(adding ? "Участник добавлен" : "Изменения сохранены");
        close();
      },
    });
  }
  return (
    <Modal
      isOpen
      onOpenChange={close}
      title={headings[action]}
      description={
        editing
          ? task.member.name
          : action === "rename_org"
            ? "Изменение коснётся всех пространств организации."
            : space.name
      }
      actions={
        <>
          <Button onPress={close}>Отмена</Button>
          <Button variant="primary" isDisabled={change.isPending || !valid} onPress={submit}>
            {adding ? "Добавить" : "Сохранить"}
          </Button>
        </>
      }
    >
      <div className={s.stack}>
        {adding && (
          <TextField
            label="Электронная почта"
            type="email"
            autoComplete="off"
            value={email}
            onChange={setEmail}
            isRequired
            maxLength={254}
            description="Укажите адрес действующего пользователя FreightFlow. Доступ откроется сразу."
          />
        )}
        {adding || editing ? (
          <>
            <Select label="Роль" value={role} options={memberRoles} onChange={setRole} />
            <p className={s.muted}>
              {role === "reader"
                ? "Читатель видит материалы и обсуждения в пределах прав своей учётной записи. С единственной ролью «Водитель» доступны только назначенные рейсы."
                : "Редактор может делиться своими отчётами и сценариями, оставлять комментарии."}
            </p>
            {editing && task.member.role === "editor" && role === "reader" && (
              <p role="status">
                При смене роли публикации участника исчезнут из пространства. Оригиналы останутся у автора.
              </p>
            )}
          </>
        ) : (
          <TextField label={headings[action]} value={name} onChange={setName} maxLength={100} isRequired />
        )}
      </div>
    </Modal>
  );
}

export function ManageSpace({
  space,
  members,
  userId,
  removed,
}: {
  space: Space;
  members: Member[];
  userId: string;
  removed: () => void;
}) {
  const [task, setTask] = useState<Task>();
  const [memberFilter, filterMembers] = useState("");
  const found = members.filter((m) =>
    m.name.toLocaleLowerCase("ru").includes(memberFilter.trim().toLocaleLowerCase("ru")),
  );
  const [leaving, setLeaving] = useState(false);
  const owner = space.role === "owner";
  const change = useChange();
  return (
    <Section
      title={`Участники · ${members.length}`}
      actions={
        owner ? (
          <Button size="sm" onPress={() => setTask({ action: "add_member" })}>
            <UserPlus size={15} aria-hidden />
            Добавить
          </Button>
        ) : undefined
      }
    >
      <div className={s.stack}>
        {members.length > 1 && (
          <TextField label="Поиск участников" type="search" value={memberFilter} onChange={filterMembers} />
        )}
        {!found.length && <p role="status">Участники не найдены.</p>}
        <ul className={s.list}>
          {found.map((m) => (
            <li key={m.id} className={s.item}>
              <span className={s.avatar} aria-hidden>
                {initials(m.name)}
              </span>
              <div className={s.content}>
                <strong>
                  {m.name}
                  {userId === m.id ? " (вы)" : ""}
                </strong>
                <p className={s.muted}>{roles[m.role]}</p>
              </div>
              {owner && m.role !== "owner" && (
                <div className={s.actions}>
                  <Button
                    size="sm"
                    aria-label={`Изменить роль для ${m.name}`}
                    onPress={() => setTask({ action: "change_role", member: m })}
                  >
                    <Pencil size={14} aria-hidden />
                    Роль
                  </Button>
                  <ConfirmDelete
                    label={`Удалить участника «${m.name}»`}
                    description="Он потеряет доступ к пространству. Его публикации исчезнут из списка, комментарии сохранятся."
                    pending={change.isPending}
                    onConfirm={() => change.mutate({ action: "remove_member", space: space.id, target: m.id })}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
        {owner ? (
          <details className={s.settings}>
            <summary className="disclosure learn">
              <span>
                <Settings2 size={16} aria-hidden /> Настройки
              </span>
              <span className="disclosure-state" aria-hidden="true" />
            </summary>
            <div className={s.stack}>
              <Button size="sm" onPress={() => setTask({ action: "rename" })}>
                Переименовать пространство
              </Button>
              <Button size="sm" onPress={() => setTask({ action: "rename_org" })}>
                Переименовать организацию
              </Button>
              <ConfirmDelete
                withText
                label="Удалить пространство"
                description={`Пространство «${space.name}» со всеми проектами и обсуждениями будет удалено. Если это последнее пространство организации, она тоже будет удалена. Исходные отчёты и сценарии сохранятся.`}
                pending={change.isPending}
                onConfirm={() => change.mutate({ action: "delete", space: space.id }, { onSuccess: removed })}
              />
            </div>
          </details>
        ) : (
          <Button size="sm" onPress={() => setLeaving(true)}>
            <LogOut size={15} aria-hidden />
            Покинуть пространство
          </Button>
        )}
      </div>
      {task && <SettingsModal space={space} task={task} close={() => setTask(undefined)} />}
      {leaving && (
        <Modal
          isOpen
          onOpenChange={setLeaving}
          title={`Покинуть «${space.name}»?`}
          description="Ваши публикации исчезнут из списка, комментарии останутся. Вернуть доступ сможет владелец."
          actions={
            <>
              <Button onPress={() => setLeaving(false)}>Отмена</Button>
              <Button
                variant="danger"
                isDisabled={change.isPending}
                onPress={() =>
                  change.mutate({ action: "remove_member", space: space.id, target: userId }, { onSuccess: removed })
                }
              >
                Выйти
              </Button>
            </>
          }
        />
      )}
    </Section>
  );
}
