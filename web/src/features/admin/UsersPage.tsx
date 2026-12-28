import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Input, Menu, MenuItem, MenuTrigger, Popover, SearchField, Separator } from "react-aria-components";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { Guard } from "@/app/Guard";
import { $api, problemMessage, type Schemas } from "@/shared/api/client";
import { can, useMe } from "@/shared/auth";
import { ago } from "@/shared/format";
import { roleTitle } from "@/shared/names";
import { usePageState } from "@/shared/pageTrail";
import {
  Badge,
  Button,
  Checkbox,
  cellClass,
  EmptyState,
  IconButton,
  Modal,
  menuItemClass,
  menuSeparatorClass,
  PageHeader,
  popoverClass,
  Section,
  Select,
  Skeleton,
  tableClass,
} from "@/shared/ui";
import { CopyValue } from "@/shared/ui/CopyValue";
import { applyServerErrors, FormTextField } from "@/shared/ui/form";
import { toast } from "@/shared/ui/toast";
import s from "./admin.module.css";
import { RoleLabel } from "./RoleLabel";
import { RevokeSessions } from "./SystemControls";

type User = Schemas["User"];
type Dialog =
  | { kind: "details"; user: User }
  | { kind: "status"; user: User }
  | { kind: "create" }
  | { kind: "invite" }
  | { kind: "edit"; user: User }
  | { kind: "reset2fa"; user: User };

export function UsersPage() {
  return (
    <Guard permission="users.manage">
      <UserList />
    </Guard>
  );
}

function UserList() {
  const qc = useQueryClient();
  const me = useMe();
  const users = $api.useQuery("get", "/admin/users");
  const roles = $api.useQuery("get", "/admin/roles");
  const perms = $api.useQuery("get", "/permissions");
  const [role, setRole] = usePageState("role", "all");
  const [state, setState] = usePageState("state", "all");
  const [security, setSecurity] = usePageState("security", "all");
  const [sort, setSort] = usePageState("sort", "name");
  const [query, setQuery] = usePageState("query", "");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["get", "/admin/users"] });

  const setStatus = $api.useMutation("patch", "/admin/users/{userId}", {
    onSuccess: (u) => {
      close();
      void refresh();
      toast.success(u.status === "blocked" ? "Пользователь заблокирован" : "Пользователь разблокирован");
    },
    onError: (e) => toast.error(problemMessage(e)),
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = users.data ?? [];
    return list
      .filter(
        (u) =>
          (!q || [u.name, u.email, u.id].join(" ").toLowerCase().includes(q)) &&
          (role === "all" || u.roles.includes(role)) &&
          (state === "all" || (state === "never" ? !u.lastLoginAt : state === u.status)) &&
          (security === "all" || (security === "on") === u.totpEnabled),
      )
      .sort((a, b) =>
        sort === "name"
          ? a.name.localeCompare(b.name, "ru")
          : sort === "new"
            ? Date.parse(b.createdAt) - Date.parse(a.createdAt)
            : (b.lastLoginAt ? Date.parse(b.lastLoginAt) : 0) - (a.lastLoginAt ? Date.parse(a.lastLoginAt) : 0),
      );
  }, [users.data, query, state, role, sort, security]);
  const user = dialog?.kind === "details" ? dialog.user : null;
  const effective = new Set(roles.data?.filter((r) => user?.roles.includes(r.code)).flatMap((r) => r.permissions));
  const reset = () => {
    setRole("all");
    setState("all");
    setSecurity("all");
    setQuery("");
    setSort("name");
  };
  const date = (at?: string) =>
    at ? new Date(at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" }) : "Не входил";
  const exportList = () => {
    const rows = [
      ["Имя", "Почта", "Роли", "Статус", "2FA", "Создан (МСК)", "Последний вход (МСК)"],
      ...filtered.map((u) => [
        u.name,
        u.email,
        u.roles.map((r) => roleTitle(r)).join(", "),
        u.status === "active" ? "Активен" : "Заблокирован",
        u.totpEnabled ? "Да" : "Нет",
        date(u.createdAt),
        date(u.lastLoginAt),
      ]),
    ];
    const csv = rows
      .map((row) => row.map((v) => '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : "") + v.replaceAll('"', '""') + '"').join(";"))
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    a.download = "users.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  const onAction = (u: User, key: string) => {
    switch (key) {
      case "edit":
        setDialog({ kind: "edit", user: u });
        break;
      case "reset2fa":
        setDialog({ kind: "reset2fa", user: u });
        break;
      case "block":
      case "unblock":
        setDialog({ kind: "status", user: u });
        break;
    }
  };

  return (
    <>
      <PageHeader
        illustration="team"
        title="Пользователи"
        actions={
          <>
            <Button onPress={() => setDialog({ kind: "create" })}>Создать</Button>
            <Button variant="primary" onPress={() => setDialog({ kind: "invite" })}>
              Пригласить
            </Button>
          </>
        }
      />
      <Section flush>
        <div className={s.userFilters}>
          <Select
            label="Роль"
            value={role}
            onChange={setRole}
            options={[{ id: "all", label: "Все роли" }, ...(roles.data ?? []).map(roleOption)]}
          />
          <Select
            label="Статус и вход"
            value={state}
            onChange={setState}
            options={[
              { id: "all", label: "Все" },
              { id: "active", label: "Активные" },
              { id: "blocked", label: "Заблокированные" },
              { id: "never", label: "Не входили" },
            ]}
          />
          <Select
            label="Защита входа"
            value={security}
            onChange={setSecurity}
            options={[
              { id: "all", label: "Любая" },
              { id: "on", label: "С 2FA" },
              { id: "off", label: "Без 2FA" },
            ]}
          />
          <Select
            label="Сортировка"
            value={sort}
            onChange={setSort}
            options={[
              { id: "name", label: "По имени" },
              { id: "new", label: "Сначала новые" },
              { id: "last", label: "По последнему входу" },
            ]}
          />
        </div>
        <div className={s.toolbar}>
          <SearchField aria-label="Поиск пользователей" value={query} onChange={setQuery} className={s.search}>
            <Search size={15} aria-hidden />
            <Input placeholder="Имя или адрес" />
          </SearchField>
          <Button onPress={reset}>Сбросить</Button>
          {can(me.data, "exports.create") && (
            <Button onPress={exportList} isDisabled={!filtered.length}>
              Скачать список CSV
            </Button>
          )}
          {users.data && (
            <span className={s.count}>
              {filtered.length} из {users.data.length}
            </span>
          )}
        </div>
        {users.isPending ? (
          <div className={s.pad}>
            <Skeleton height={36} />
          </div>
        ) : users.isError ? (
          <div role="alert" className={s.pad}>
            Не удалось загрузить пользователей. <Button onPress={() => void users.refetch()}>Повторить</Button>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState illustration="roster" title="Никого не найдено">
            Измените запрос поиска.
          </EmptyState>
        ) : (
          <table data-cards="" aria-label="Пользователи" className={tableClass}>
            <thead>
              <tr>
                <th>Пользователь</th>
                <th>Роли</th>
                <th>2FA</th>
                <th>Статус</th>
                <th>Последний вход</th>
                <th aria-label="Действия" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className={s.strong}>
                      <button
                        type="button"
                        className={s.account}
                        onClick={() => setDialog({ kind: "details", user: u })}
                      >
                        {u.name}
                      </button>
                      {u.id === me.data?.id && <span className={s.muted}> (вы)</span>}
                    </div>
                    <div className={s.muted}>{u.email}</div>
                  </td>
                  <td data-label="Роли">
                    <div className={s.badges}>
                      {u.roles.map((r) => (
                        <Badge key={r} tone="info" plain>
                          {roleTitle(r)}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td data-label="2FA">{u.totpEnabled ? <Badge tone="ok">Включена</Badge> : <Badge>Нет</Badge>}</td>
                  <td data-label="Статус">
                    {u.status === "active" ? <Badge tone="ok">Активен</Badge> : <Badge tone="crit">Заблокирован</Badge>}
                  </td>
                  <td data-label="Последний вход" className={s.muted}>
                    {u.lastLoginAt ? ago(u.lastLoginAt) : "Не входил"}
                  </td>
                  <td data-label="Действия" className={cellClass.right}>
                    <MenuTrigger>
                      <IconButton label={`Действия: ${u.name}`}>
                        <MoreHorizontal size={17} />
                      </IconButton>
                      <Popover className={popoverClass} placement="bottom end">
                        <Menu aria-label="Действия" onAction={(k) => onAction(u, String(k))}>
                          <MenuItem id="edit" className={menuItemClass}>
                            Изменить
                          </MenuItem>
                          {u.totpEnabled && (
                            <MenuItem id="reset2fa" className={menuItemClass}>
                              Сбросить 2FA
                            </MenuItem>
                          )}
                          {u.id !== me.data?.id && (
                            <>
                              <Separator className={menuSeparatorClass} />
                              {u.status === "active" ? (
                                <MenuItem id="block" className={menuItemClass}>
                                  Заблокировать
                                </MenuItem>
                              ) : (
                                <MenuItem id="unblock" className={menuItemClass}>
                                  Разблокировать
                                </MenuItem>
                              )}
                            </>
                          )}
                        </Menu>
                      </Popover>
                    </MenuTrigger>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {user && (
        <Modal
          isOpen
          title={user.name}
          description={user.email}
          onOpenChange={(v) => !v && close()}
          actions={
            <>
              <Button onPress={() => onAction(user, "edit")}>Изменить</Button>
              {can(me.data, "audit.view") && (
                <Button onPress={() => window.location.assign("/admin/audit?actorId=" + encodeURIComponent(user.id))}>
                  Журнал действий
                </Button>
              )}
              <Button onPress={close}>Закрыть</Button>
            </>
          }
        >
          <dl className={s.details}>
            <dt>Состояние</dt>
            <dd>
              {user.status === "active" ? "Активен" : "Заблокирован"} · {user.totpEnabled ? "2FA включена" : "Без 2FA"}
            </dd>
            <dt>Создан (МСК)</dt>
            <dd>{date(user.createdAt)}</dd>
            <dt>Вход (МСК)</dt>
            <dd>{date(user.lastLoginAt)}</dd>
            <dt>Роли</dt>
            <dd>{user.roles.map((r) => roleTitle(r)).join(", ")}</dd>
          </dl>
          {user.status === "active" &&
            user.id !== me.data?.id &&
            can(me.data, "audit.view") &&
            can(me.data, "settings.manage") && <RevokeSessions id={user.id} name={user.name} close={close} />}
          <h3>Права по всем ролям</h3>
          {perms.data && roles.data ? (
            <ul className={s.rights}>
              {perms.data
                .filter((p) => effective.has(p.code))
                .map((p) => (
                  <li key={p.code}>
                    {p.title}
                    <code>{p.code}</code>
                  </li>
                ))}
            </ul>
          ) : perms.isError || roles.isError ? (
            "Права недоступны"
          ) : (
            "Загрузка…"
          )}
        </Modal>
      )}
      {dialog?.kind === "status" && (
        <Modal
          isOpen
          title={dialog.user.status === "active" ? "Заблокировать пользователя?" : "Разблокировать пользователя?"}
          description={dialog.user.email}
          onOpenChange={(v) => !v && !setStatus.isPending && close()}
          actions={
            <>
              <Button onPress={close} isDisabled={setStatus.isPending}>
                Отмена
              </Button>
              <Button
                variant="primary"
                isDisabled={setStatus.isPending}
                onPress={() =>
                  setStatus.mutate({
                    params: { path: { userId: dialog.user.id } },
                    body: { status: dialog.user.status === "active" ? "blocked" : "active" },
                  })
                }
              >
                Подтвердить
              </Button>
            </>
          }
        >
          {dialog.user.name}{" "}
          {dialog.user.status === "active" ? "потеряет доступ к системе." : "снова сможет войти в систему."}
        </Modal>
      )}
      <CreateUserDialog isOpen={dialog?.kind === "create"} onClose={close} onDone={refresh} />
      <InviteDialog isOpen={dialog?.kind === "invite"} onClose={close} />
      {dialog?.kind === "edit" && <EditUserDialog user={dialog.user} onClose={close} onDone={refresh} />}
      {dialog?.kind === "reset2fa" && <ResetTwoFactorDialog user={dialog.user} onClose={close} onDone={refresh} />}
    </>
  );
}

function roleOption({ code, name }: { code: string; name: string }) {
  return { id: code, label: name, content: <RoleLabel code={code} name={name} /> };
}

function RolePicker({ value, onChange, error }: { value: string[]; onChange: (v: string[]) => void; error?: string }) {
  const roles = $api.useQuery("get", "/admin/roles", {}, { staleTime: Number.POSITIVE_INFINITY });
  return (
    <fieldset className={`field ${s.fieldset}`}>
      <legend className="label">Роли</legend>
      <div className={s.roleList}>
        {(roles.data ?? []).map((r) => (
          <Checkbox
            key={r.code}
            isSelected={value.includes(r.code)}
            onChange={(on) => onChange(on ? [...value, r.code] : value.filter((c) => c !== r.code))}
          >
            <span>
              <RoleLabel code={r.code} name={r.name} />
              <span className={s.roleHint}>{r.description}</span>
            </span>
          </Checkbox>
        ))}
      </div>
      {value.includes("driver") && value.length > 1 && (
        <div className={`notice notice-info ${s.driverNotice}`}>
          <p>Права ролей складываются. Если нужны только свои рейсы, достаточно роли «Водитель».</p>
          <Button type="button" size="sm" onPress={() => onChange(["driver"])}>
            Оставить только «Водителя»
          </Button>
        </div>
      )}
      {error && <div className="field-error">{error}</div>}
    </fieldset>
  );
}

const rolesField = z.array(z.string()).min(1, "Выберите хотя бы одну роль");

const createSchema = z.object({
  email: z.email("Некорректный адрес"),
  name: z.string().trim().min(1, "Укажите имя").max(200),
  password: z.string().min(12, "Не менее 12 символов").max(128),
  roles: rolesField,
});

function CreateUserDialog({ isOpen, onClose, onDone }: { isOpen: boolean; onClose: () => void; onDone: () => void }) {
  const form = useForm({
    resolver: zodResolver(createSchema),
    defaultValues: { email: "", name: "", password: "", roles: ["viewer"] },
  });
  const create = $api.useMutation("post", "/admin/users", {
    onSuccess: () => {
      toast.success("Пользователь создан");
      onDone();
      close();
    },
    onError: (e) => applyServerErrors(form.setError, e),
  });
  const close = () => {
    form.reset();
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => !open && close()}
      title="Новый пользователь"
      description="Передайте пароль лично. Попросите сменить его при первом входе."
    >
      <form onSubmit={form.handleSubmit((v) => create.mutate({ body: v }))} noValidate>
        <FormTextField control={form.control} name="email" label="Электронная почта" type="email" autoFocus />
        <FormTextField control={form.control} name="name" label="Имя" />
        <FormTextField
          control={form.control}
          name="password"
          label="Пароль"
          type="password"
          autoComplete="new-password"
          description="Не менее 12 символов"
        />
        <Controller
          control={form.control}
          name="roles"
          render={({ field, fieldState }) => (
            <RolePicker value={field.value} onChange={field.onChange} error={fieldState.error?.message} />
          )}
        />
        <div className={s.modalActions}>
          <Button variant="ghost" onPress={close}>
            Отмена
          </Button>
          <Button type="submit" variant="primary" isDisabled={create.isPending}>
            Создать
          </Button>
        </div>
      </form>
    </Modal>
  );
}

const inviteSchema = z.object({
  email: z.email("Некорректный адрес"),
  role: z.string().min(1),
});

function InviteDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const roles = $api.useQuery("get", "/admin/roles", {}, { enabled: isOpen, staleTime: Number.POSITIVE_INFINITY });
  const form = useForm({ resolver: zodResolver(inviteSchema), defaultValues: { email: "", role: "viewer" } });
  const [created, setCreated] = useState<Schemas["InviteCreated"] | null>(null);
  const invite = $api.useMutation("post", "/admin/invites", {
    onSuccess: (r) => setCreated(r),
    onError: (e) => applyServerErrors(form.setError, e),
  });
  const close = () => {
    form.reset();
    setCreated(null);
    onClose();
  };
  const options = (roles.data ?? []).map(roleOption);

  if (created) {
    return (
      <Modal
        isOpen={isOpen}
        onOpenChange={(open) => !open && close()}
        title={created.emailSent ? "Приглашение отправлено" : "Письмо не отправлено"}
        description={
          created.emailSent
            ? `Письмо со ссылкой отправлено на ${created.email}. Ссылку можно передать и самому — она действует ${created.expiresInHours} часа.`
            : `Почта на сервере не настроена или недоступна. Передайте ссылку для ${created.email} сами — она действует ${created.expiresInHours} часа и подходит только один раз.`
        }
        actions={
          <Button variant="primary" onPress={close}>
            Готово
          </Button>
        }
      >
        <div className={s.secret}>
          <code>{created.link}</code>
          <CopyValue value={created.link} compact label="Скопировать ссылку" />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => !open && close()}
      title="Пригласить пользователя"
      description="Приглашение придёт на почту. Ссылку можно скопировать, она действует 72 часа."
    >
      <form onSubmit={form.handleSubmit((v) => invite.mutate({ body: v }))} noValidate>
        <FormTextField control={form.control} name="email" label="Электронная почта" type="email" autoFocus />
        <Controller
          control={form.control}
          name="role"
          render={({ field }) => (
            <div className="field">
              <Select label="Роль" options={options} value={field.value} onChange={field.onChange} />
            </div>
          )}
        />
        <div className={s.modalActions}>
          <Button variant="ghost" onPress={close}>
            Отмена
          </Button>
          <Button type="submit" variant="primary" isDisabled={invite.isPending}>
            Отправить приглашение
          </Button>
        </div>
      </form>
    </Modal>
  );
}

const editSchema = z.object({
  name: z.string().trim().min(1, "Укажите имя").max(200),
  roles: rolesField,
});

function EditUserDialog({ user, onClose, onDone }: { user: User; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const me = useMe();
  const form = useForm({ resolver: zodResolver(editSchema), defaultValues: { name: user.name, roles: user.roles } });
  const update = $api.useMutation("patch", "/admin/users/{userId}", {
    onSuccess: () => {
      toast.success("Изменения сохранены");
      onDone();
      if (user.id === me.data?.id) {
        void qc.invalidateQueries({ queryKey: ["get", "/me"] });
      }
      onClose();
    },
    onError: (e) => applyServerErrors(form.setError, e),
  });

  return (
    <Modal isOpen onOpenChange={(open) => !open && onClose()} title="Изменить пользователя" description={user.email}>
      <form
        onSubmit={form.handleSubmit((v) => update.mutate({ params: { path: { userId: user.id } }, body: v }))}
        noValidate
      >
        <FormTextField control={form.control} name="name" label="Имя" />
        <Controller
          control={form.control}
          name="roles"
          render={({ field, fieldState }) => (
            <RolePicker value={field.value} onChange={field.onChange} error={fieldState.error?.message} />
          )}
        />
        <div className={s.modalActions}>
          <Button variant="ghost" onPress={onClose}>
            Отмена
          </Button>
          <Button type="submit" variant="primary" isDisabled={update.isPending || !form.formState.isDirty}>
            Сохранить
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ResetTwoFactorDialog({ user, onClose, onDone }: { user: User; onClose: () => void; onDone: () => void }) {
  const reset = $api.useMutation("delete", "/admin/users/{userId}/totp", {
    onSuccess: () => {
      toast.success("Двухфакторная защита сброшена");
      onDone();
      onClose();
    },
    onError: (e) => toast.error(problemMessage(e)),
  });
  return (
    <Modal
      isOpen
      onOpenChange={(open) => !open && onClose()}
      title="Сбросить двухфакторную защиту"
      description={`${user.name} войдёт по паролю и подключит защиту заново. Резервные коды будут удалены.`}
      actions={
        <>
          <Button variant="ghost" onPress={onClose}>
            Отмена
          </Button>
          <Button
            variant="danger"
            isDisabled={reset.isPending}
            onPress={() => reset.mutate({ params: { path: { userId: user.id } } })}
          >
            Сбросить 2FA
          </Button>
        </>
      }
    />
  );
}
