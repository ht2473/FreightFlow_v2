import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Building2,
  CheckCheck,
  FileCheck2,
  FileWarning,
  Inbox,
  Mail,
  MailOpen,
  Trash2,
  TriangleAlert,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Button as AriaButton, Dialog, DialogTrigger, Popover } from "react-aria-components";
import { $api, fetchClient, isProblem } from "@/shared/api/client";
import { useServerEvent } from "@/shared/api/events";
import { ago } from "@/shared/format";
import { Button, iconButtonClass, popoverClass } from "@/shared/ui";
import { PopoverTitle } from "@/shared/ui/overlays";
import { toast } from "@/shared/ui/toast";
import { useDebounced } from "@/shared/useDebounced";
import s from "./shell.module.css";

interface NotificationEvent {
  severity?: string;
  title?: string;
}

type Confirmation =
  | { operation: "archive" }
  | { operation: "clearArchive"; archiveVersion: string; count: number }
  | { operation: "deleteInbox" | "deleteArchived"; id: string; title: string };

/** Центр уведомлений и архив пользователя. */
export function NotificationBell() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("all");
  const [confirm, setConfirm] = useState<Confirmation>();
  const [query, setQuery] = useState("");
  const q = useDebounced(open ? query.trim() : "");
  const filtering = Boolean(q || query.trim());
  const archive = mode === "archive";
  const list = useInfiniteQuery({
    queryKey: ["get", "/me/notifications", mode, q],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const { data, error } = await fetchClient.GET("/me/notifications", {
        params: {
          query: { q: q || undefined, limit: 20, cursor: pageParam, archived: archive, unread: mode === "unread" },
        },
        signal,
      });
      if (!data || error) throw error ?? new Error();
      return data;
    },
    getNextPageParam: (last) => last.next,
    staleTime: 30000,
    refetchOnWindowFocus: "always",
  });
  const refresh = () => qc.invalidateQueries({ predicate: (q) => q.queryKey[1] === "/me/notifications" });
  useServerEvent("notification.created", (data) => {
    refresh();
    const e = data as NotificationEvent;
    if (e.severity === "critical" && e.title) {
      toast.error(`Критичный алерт: ${e.title}`);
    }
  });
  useServerEvent("reconnected", refresh);
  const read = $api.useMutation("post", "/me/notifications/read", {
    onSuccess: async (_, { body }) => {
      if (body.operation === "clearArchive") toast.success("Архив очищен");
      if (body.operation === "deleteInbox" || body.operation === "deleteArchived") toast.success("Уведомление удалено");
      setConfirm(undefined);
      await refresh();
    },
    onError: (error) => {
      if (isProblem(error) && error.code === "inbox_changed") {
        setConfirm(undefined);
        void refresh();
        toast.error("Список изменился. Проверьте уведомления ещё раз.");
      } else toast.error("Не удалось изменить уведомления. Повторите попытку.");
    },
  });
  const update = (operation: string, id?: string) =>
    read.mutate({ body: { operation, ...(id ? { ids: [id] } : { all: true }) } });
  const first = list.data?.pages[0];
  const version = first?.archiveVersion;
  const count = first?.archivedCount ?? 0;
  const [expanded, setExpanded] = useState("");
  const unread = list.data?.pages[0]?.unread ?? 0;
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const label = unread > 0 ? `Уведомления, непрочитанных: ${unread}` : "Уведомления";
  return (
    <DialogTrigger
      isOpen={open}
      onOpenChange={(value) => {
        setOpen(value);
        setConfirm(undefined);
        if (!value) {
          setMode("all");
          setQuery("");
        } else void refresh();
      }}
    >
      <AriaButton className={`${iconButtonClass} ${s.bell}`} aria-label={label}>
        <Bell size={18} strokeWidth={1.7} aria-hidden />
        {unread > 0 && <span className={s.bellBadge} data-count={unread > 99 ? "99+" : unread} aria-hidden />}
      </AriaButton>
      <Popover className={popoverClass} placement="bottom end">
        <Dialog className={s.notificationPanel} aria-label="Уведомления">
          <PopoverTitle
            title="Уведомления"
            close={() => {
              setOpen(false);
              setQuery("");
              setMode("all");
              setConfirm(undefined);
            }}
          />
          <fieldset className={s.bellTabs} aria-label="Вид уведомлений">
            {Object.entries({ all: "Все", unread: "Непрочитанные", archive: "Архив" }).map(([id, title]) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === mode}
                onClick={() => {
                  setMode(id);
                  setConfirm(undefined);
                }}
              >
                {title}
              </button>
            ))}
          </fieldset>
          {confirm ? (
            <div
              className={s.confirmInbox}
              role="alertdialog"
              aria-labelledby="inbox-question"
              aria-describedby="inbox-detail"
            >
              <strong id="inbox-question">
                {confirm.operation === "archive"
                  ? "Отправить все входящие в архив?"
                  : confirm.operation === "clearArchive"
                    ? "Очистить архив?"
                    : "Удалить уведомление?"}
              </strong>
              <p id="inbox-detail">
                {confirm.operation === "archive" ? (
                  "Сообщения станут прочитанными. Их можно вернуть во входящие."
                ) : (
                  <>
                    {confirm.operation === "clearArchive" ? (
                      `Будут удалены все сообщения (${confirm.count}).`
                    ) : (
                      <span className={s.deleteTitle}>«{confirm.title}»</span>
                    )}{" "}
                    Восстановить удалённое нельзя. Отчёты и алерты сохранятся.
                  </>
                )}
              </p>
              <div className={s.inboxButtons}>
                <Button autoFocus size="sm" isDisabled={read.isPending} onPress={() => setConfirm(undefined)}>
                  Отмена
                </Button>
                <Button
                  size="sm"
                  variant={confirm.operation === "archive" ? "primary" : "danger"}
                  isDisabled={read.isPending}
                  onPress={() => {
                    if (confirm.operation === "clearArchive")
                      read.mutate({
                        body: { operation: "clearArchive", all: true, archiveVersion: confirm.archiveVersion },
                      });
                    else if (confirm.operation === "archive") update("archive");
                    else update(confirm.operation, confirm.id);
                  }}
                >
                  {confirm.operation === "archive"
                    ? "В архив"
                    : confirm.operation === "clearArchive"
                      ? "Удалить всё"
                      : "Удалить"}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className={s.inboxFilter}>
                <input
                  className="input"
                  type="search"
                  aria-label="Поиск уведомлений"
                  placeholder="Поиск по заголовку и тексту"
                  maxLength={120}
                  value={query}
                  onChange={(e) => setQuery(e.currentTarget.value)}
                />
                {query && (
                  <Button size="sm" onPress={() => setQuery("")}>
                    Сбросить
                  </Button>
                )}
              </div>
              {!filtering && !list.isError && items.length > 0 && (
                <div className={s.inboxButtons}>
                  {!archive && unread > 0 && (
                    <Button size="sm" isDisabled={read.isPending} onPress={() => update("read")}>
                      <CheckCheck size={15} aria-hidden /> Прочитать все
                    </Button>
                  )}
                  {mode === "all" && (
                    <Button size="sm" isDisabled={read.isPending} onPress={() => setConfirm({ operation: "archive" })}>
                      <Archive size={15} aria-hidden /> Все в архив
                    </Button>
                  )}
                  {archive && version && count > 0 && (
                    <>
                      <span className={s.archiveTotal}>В архиве · {count}</span>
                      <Button
                        size="sm"
                        isDisabled={read.isPending}
                        onPress={() => setConfirm({ operation: "clearArchive", archiveVersion: version, count })}
                      >
                        <Trash2 size={15} aria-hidden /> Очистить архив
                      </Button>
                    </>
                  )}
                </div>
              )}
              {list.isError ? (
                <div role="alert" className={s.confirmInbox}>
                  Ошибка загрузки. <Button onPress={() => void list.refetch()}>Повторить</Button>
                </div>
              ) : list.isPending ? (
                <p className={s.confirmInbox}>Загрузка…</p>
              ) : items.length === 0 ? (
                <div className={s.notifications}>
                  {archive ? (
                    <Archive size={26} aria-hidden />
                  ) : mode === "unread" ? (
                    <BellOff size={26} aria-hidden />
                  ) : (
                    <Inbox size={26} aria-hidden />
                  )}
                  <div>
                    {q
                      ? "По вашему запросу ничего не найдено"
                      : archive
                        ? "Архив пуст"
                        : mode === "unread"
                          ? "Все уведомления прочитаны"
                          : "Входящих уведомлений нет"}
                  </div>
                </div>
              ) : (
                <ul key={mode + ":" + q} className={s.notificationList}>
                  {items.map((n) => (
                    <li key={n.id}>
                      <button
                        type="button"
                        className={s.notification}
                        data-unread={!n.readAt}
                        data-severity={n.severity}
                        onClick={() => {
                          if (!n.readAt) {
                            update("read", n.id);
                          }
                          const objectId =
                            n.kind === "facility_changed" && n.link?.match(/^\/facilities\/([a-f0-9-]{36})$/)?.[1];
                          if (
                            !objectId &&
                            !n.alertId &&
                            !n.link?.startsWith("/reports?") &&
                            !n.link?.startsWith("/workspaces?")
                          ) {
                            setExpanded((prev) => (prev === n.id ? "" : n.id));
                            return;
                          }
                          setOpen(false);
                          setQuery("");
                          setMode("all");
                          if (objectId) {
                            void navigate({ to: "/facilities/$facilityId", params: { facilityId: objectId } });
                          } else if (n.alertId) {
                            void navigate({ to: "/alerts", search: { alert: n.alertId } });
                          } else if (n.link?.startsWith("/workspaces?")) {
                            const params = new URLSearchParams(n.link.slice("/workspaces?".length));
                            const focus = params.get("focus");
                            void navigate({
                              to: "/workspaces",
                              search: {
                                space: params.get("space") ?? undefined,
                                project: params.get("project") ?? undefined,
                                focus: focus === "chat" || focus === "materials" ? focus : undefined,
                              },
                            });
                          } else if (n.link?.startsWith("/reports?")) {
                            const report = new URLSearchParams(n.link.slice("/reports?".length)).get("report");
                            void navigate({ to: "/reports", search: { report: report ?? undefined } });
                          }
                        }}
                      >
                        <span className={s.notificationText}>
                          {n.kind === "workspace" ? (
                            <Users size={17} aria-hidden />
                          ) : n.kind === "facility_changed" ? (
                            <Building2 size={17} aria-hidden />
                          ) : n.kind === "report_ready" ? (
                            <FileCheck2 size={17} aria-hidden />
                          ) : n.kind === "report_failed" ? (
                            <FileWarning size={17} aria-hidden />
                          ) : n.severity === "critical" ? (
                            <TriangleAlert size={17} aria-hidden />
                          ) : (
                            <Bell size={16} aria-hidden />
                          )}
                          <span>{n.title}</span>
                        </span>
                        {n.body && <span className={s.notificationBody}>{n.body}</span>}
                        <span className={s.notificationTime}>
                          {!n.readAt && <span className="visually-hidden">Непрочитано. </span>}
                          {expanded === n.id ? new Date(n.createdAt).toLocaleString("ru-RU") : ago(n.createdAt)}{" "}
                          {n.alertId
                            ? " · Открыть алерт"
                            : n.kind === "facility_changed" && n.link
                              ? " · К объекту"
                              : n.link?.startsWith("/workspaces?")
                                ? " · В пространство"
                                : n.link?.startsWith("/reports?")
                                  ? " · К отчёту"
                                  : expanded === n.id
                                    ? " · Свернуть"
                                    : " · Точное время"}
                        </span>
                      </button>
                      <div className={s.inboxButtons}>
                        {!archive && (
                          <Button
                            size="sm"
                            variant="ghost"
                            isDisabled={read.isPending}
                            onPress={() => update(n.readAt ? "unread" : "read", n.id)}
                          >
                            {n.readAt ? <Mail size={15} aria-hidden /> : <MailOpen size={15} aria-hidden />}
                            {n.readAt ? "В непрочитанные" : "Прочитать"}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          isDisabled={read.isPending}
                          onPress={() => update(archive ? "restore" : "archive", n.id)}
                        >
                          {archive ? <ArchiveRestore size={15} aria-hidden /> : <Archive size={15} aria-hidden />}
                          {archive ? "Вернуть во входящие" : "В архив"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className={s.removeMessage}
                          aria-label={`Удалить уведомление «${n.title}»`}
                          isDisabled={read.isPending}
                          onPress={() =>
                            setConfirm({
                              operation: archive ? "deleteArchived" : "deleteInbox",
                              id: n.id,
                              title: n.title,
                            })
                          }
                        >
                          <Trash2 size={15} aria-hidden />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {list.hasNextPage && (
                <Button isDisabled={list.isFetching} onPress={() => void list.fetchNextPage()}>
                  Показать ещё
                </Button>
              )}
            </>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
