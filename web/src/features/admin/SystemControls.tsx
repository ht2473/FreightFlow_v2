import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Modal, Select, TextField } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import s from "./system.module.css";

export type Options = { ScenarioLimit: number; RepeatPriority: number; Announcement: string; Revision: number };
export const endpoint = "/admin/system/status";
type Control =
  | { action: "options"; options: Options }
  | { action: "mail"; enabled: boolean }
  | { action: "revoke"; id: string }
  | { action: "retry" | "ack" | "mute" | "check"; id: string };
export type Command = Control & { title: string; description: string };

export function Confirmation({
  command,
  onClose,
  onSuccess,
}: {
  command: Command;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const qc = useQueryClient();
  const [password, identify] = useState("");
  const [reason, write] = useState("");
  const [busy, lock] = useState(false);
  const [error, warn] = useState("");
  const critical = ["options", "revoke", "retry", "mail"].includes(command.action);
  const disabled = busy || !reason.trim() || (critical && !password);
  async function submit() {
    if (disabled) return;
    lock(true);
    warn("");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-FreightFlow-Action": "system" },
        body: JSON.stringify({
          Action: command.action,
          Reason: reason.trim(),
          ID: "id" in command ? command.id : undefined,
          Options: command.action === "options" ? command.options : undefined,
          MailEnabled: command.action === "mail" ? command.enabled : undefined,
          Password: critical ? password : undefined,
        }),
      });
      if (!r.ok) {
        warn(
          r.status === 429
            ? "Слишком много попыток. Повторите позже."
            : r.status === 403
              ? "Проверьте пароль и права доступа."
              : r.status === 409
                ? "Состояние изменилось. Обновите страницу и проверьте параметры."
                : "Действие не подтверждено. Проверьте состояние системы.",
        );
        return;
      }
      void qc.invalidateQueries({ queryKey: ["workspace-notice"] });
      toast.success("Действие записано в журнал");
      onSuccess();
      onClose();
    } catch {
      warn("Нет ответа сервера. Проверьте журнал перед повтором.");
    } finally {
      identify("");
      lock(false);
    }
  }
  return (
    <Modal
      title={command.title}
      description={command.description}
      isOpen
      onOpenChange={(v) => {
        if (!v && !busy) onClose();
      }}
      actions={
        <>
          <Button isDisabled={busy} onPress={onClose}>
            Отмена
          </Button>
          <Button
            variant={command.action === "revoke" ? "danger" : "primary"}
            isDisabled={disabled}
            onPress={() => void submit()}
          >
            Подтвердить
          </Button>
        </>
      }
    >
      <div className={s.stack}>
        <TextField label="Причина" maxLength={150} value={reason} onChange={write} />
        {critical && (
          <TextField
            label="Ваш пароль"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={identify}
          />
        )}
        {error && (
          <p role="alert" className="notice notice-error">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

const priorities = ["По умолчанию", "1 · Высокий", "2", "3", "4 · Низкий"].map((label, id) => ({
  id: String(id),
  label,
}));
export function SystemControls({
  options,
  open,
  mail,
  subscribed,
}: {
  options: Options;
  open: (action: Command) => void;
  mail: boolean;
  subscribed: boolean;
}) {
  const [limit, change] = useState(String(options.ScenarioLimit));
  const [priority, select] = useState(String(options.RepeatPriority));
  const [notice, write] = useState(options.Announcement);
  const valid = /^(?:[0-9]|1[0-9]|20)$/.test(limit);
  const changed =
    Number(limit) !== options.ScenarioLimit ||
    Number(priority) !== options.RepeatPriority ||
    notice.trim() !== options.Announcement;
  const label = subscribed ? "Отключить письма" : "Получать письма";
  return (
    <details className={`card ${s.settings}`}>
      <summary>Управление приложением</summary>
      <div className={s.stack}>
        <div className={s.grid}>
          <TextField
            label="Расчётов на пользователя"
            inputMode="numeric"
            maxLength={2}
            description="В очереди и работе. 0 — без дополнительного лимита."
            value={limit}
            onChange={change}
            errorMessage={valid ? undefined : "Введите число от 0 до 20"}
          />
          <Select label="Приоритет пересчёта" value={priority} options={priorities} onChange={select} />
        </div>
        <TextField
          label="Объявление для всех пользователей"
          value={notice}
          onChange={write}
          maxLength={200}
          description="До 200 знаков. Очистите поле, чтобы снять объявление."
        />
        <div className={s.row}>
          <Button
            size="sm"
            isDisabled={!valid || !changed}
            onPress={() =>
              open({
                action: "options",
                title: "Изменить параметры приложения?",
                options: {
                  Announcement: notice.trim(),
                  ScenarioLimit: Number(limit),
                  RepeatPriority: Number(priority),
                  Revision: options.Revision,
                },
                description: `Новые запуски · лимит ${Number(limit) || "не задан"}, приоритет пересчёта ${Number(priority) || "по умолчанию"}. Текущие задания продолжатся. ${notice.trim() ? `Все пользователи увидят «${notice.trim()}».` : "Объявлений не будет."}`,
              })
            }
          >
            Сохранить параметры
          </Button>
          {mail || subscribed ? (
            <Button
              size="sm"
              onPress={() =>
                open({
                  action: "mail",
                  enabled: !subscribed,
                  title: label,
                  description: "Уведомления о сбоях и восстановлении на почту вашей учётной записи.",
                })
              }
            >
              {label}
            </Button>
          ) : (
            <span>Почта не подключена</span>
          )}
        </div>
      </div>
    </details>
  );
}

export function RevokeSessions({ id, name, close }: { id: string; name: string; close: () => void }) {
  const [visible, show] = useState(false);
  return (
    <>
      <Button size="sm" onPress={() => show(true)}>
        Завершить сеансы
      </Button>
      {visible && (
        <Confirmation
          command={{
            action: "revoke",
            id,
            title: "Завершить сеансы?",
            description: `${name} потребуется войти заново на всех устройствах. Токены API продолжат действовать.`,
          }}
          onClose={() => show(false)}
          onSuccess={close}
        />
      )}
    </>
  );
}
