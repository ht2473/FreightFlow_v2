import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Bell, BellOff } from "lucide-react";
import { useState } from "react";
import { Button as AriaButton, Dialog, DialogTrigger, Popover } from "react-aria-components";
import { $api, fetchClient } from "@/shared/api/client";
import { useServerEvent } from "@/shared/api/events";
import { ago } from "@/shared/format";
import { Button, iconButtonClass, popoverClass } from "@/shared/ui";
import { PopoverTitle } from "@/shared/ui/overlays";
import { toast } from "@/shared/ui/toast";
import s from "./shell.module.css";

interface NotificationEvent {
  severity?: string;
  title?: string;
}

/** Центр уведомлений и архив пользователя. */
export function NotificationBell() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("all");
  const [confirm, setConfirm] = useState(false);
  const archive = mode === "archive";
  const list = useInfiniteQuery({
    queryKey: ["get", "/me/notifications", mode],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const { data, error } = await fetchClient.GET("/me/notifications", {
        params: { query: { limit: 20, cursor: pageParam, archived: archive, unread: mode === "unread" } },
        signal,
      });
      if (!data || error) throw error ?? new Error();
      return data;
    },
    getNextPageParam: (last) => last.next,
    staleTime: 30000,
    refetchOnWindowFocus: true,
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
    onSuccess: async () => {
      setConfirm(false);
      await refresh();
    },
    onError: () => toast.error("Не удалось изменить уведомления. Повторите попытку."),
  });
  const update = (operation: string, id?: string) =>
    read.mutate({ body: { operation, ...(id ? { ids: [id] } : { all: true }) } });
  const [expanded, setExpanded] = useState("");
  const unread = list.data?.pages[0]?.unread ?? 0;
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const label = unread > 0 ? `Уведомления, непрочитанных: ${unread}` : "Уведомления";
  return (
    <DialogTrigger
      isOpen={open}
      onOpenChange={(value) => {
        setOpen(value);
        setConfirm(false);
        if (!value) setMode("all");
        else void refresh();
      }}
    >
      <AriaButton className={`${iconButtonClass} ${s.bell}`} aria-label={label}>
        <Bell size={18} strokeWidth={1.7} aria-hidden />
        {unread > 0 && (
          <span className={s.bellBadge} aria-hidden>
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </AriaButton>
      <Popover className={popoverClass} placement="bottom end">
        <Dialog className={s.notificationPanel} aria-label="Уведомления">
          <PopoverTitle
            title="Уведомления"
            close={() => {
              setOpen(false);
              setMode("all");
              setConfirm(false);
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
                  setConfirm(false);
                }}
              >
                {title}
              </button>
            ))}
          </fieldset>
          {confirm ? (
            <div className={s.confirmInbox}>
              <p>
                Переместить все входящие в архив? Они будут отмечены прочитанными. Вернуть их можно в разделе «Архив».
              </p>
              <div className={s.inboxButtons}>
                <Button size="sm" onPress={() => setConfirm(false)}>
                  Отмена
                </Button>
                <Button size="sm" variant="primary" isDisabled={read.isPending} onPress={() => update("archive")}>
                  В архив
                </Button>
              </div>
            </div>
          ) : (
            <>
              {!archive && items.length > 0 && (
                <div className={s.inboxButtons}>
                  {unread > 0 && (
                    <Button size="sm" isDisabled={read.isPending} onPress={() => update("read")}>
                      Прочитать все
                    </Button>
                  )}
                  {mode === "all" && (
                    <Button size="sm" isDisabled={read.isPending} onPress={() => setConfirm(true)}>
                      Очистить входящие
                    </Button>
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
                  <BellOff size={18} strokeWidth={1.7} aria-hidden />
                  <div>
                    {archive
                      ? "Архив пуст"
                      : mode === "unread"
                        ? "Все уведомления прочитаны"
                        : "Входящих уведомлений нет"}
                  </div>
                </div>
              ) : (
                <ul key={mode} className={s.notificationList}>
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
                          if (!n.alertId && !n.link?.startsWith("/reports?")) {
                            setExpanded((prev) => (prev === n.id ? "" : n.id));
                            return;
                          }
                          setOpen(false);
                          setMode("all");
                          if (n.alertId) {
                            void navigate({ to: "/alerts", search: { alert: n.alertId } });
                          } else if (n.link?.startsWith("/reports?")) {
                            const report = new URLSearchParams(n.link.slice("/reports?".length)).get("report");
                            void navigate({ to: "/reports", search: { report: report ?? undefined } });
                          }
                        }}
                      >
                        <span className={s.notificationText}>{n.title}</span>
                        {n.body && <span className={s.notificationBody}>{n.body}</span>}
                        <span className={s.notificationTime}>
                          {!n.readAt && <span className="visually-hidden">Непрочитано. </span>}
                          {expanded === n.id ? new Date(n.createdAt).toLocaleString("ru-RU") : ago(n.createdAt)}{" "}
                          {n.alertId
                            ? " · Открыть алерт"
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
                            {n.readAt ? "Отметить непрочитанным" : "Отметить прочитанным"}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          isDisabled={read.isPending}
                          onPress={() => update(archive ? "restore" : "archive", n.id)}
                        >
                          {archive ? "Вернуть во входящие" : "В архив"}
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
