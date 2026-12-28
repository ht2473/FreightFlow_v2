import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send, Trash2, Webhook as WebhookIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { FacilitySubscriptions } from "@/features/facilities/FacilityWatch";
import { $api, problemMessage, type Schemas } from "@/shared/api/client";
import { can, type Me } from "@/shared/auth";
import { ago, dateTime } from "@/shared/format";
import {
  Badge,
  Button,
  cellClass,
  EmptyState,
  IconButton,
  Modal,
  Section,
  Select,
  Skeleton,
  Switch,
  TextField,
  tableClass,
} from "@/shared/ui";
import { CopyValue } from "@/shared/ui/CopyValue";
import { toast } from "@/shared/ui/toast";
import s from "./profile.module.css";

type Settings = Schemas["NotificationSettings"];
type Severity = Schemas["AlertSeverity"];

const hours = Array.from({ length: 24 }, (_, h) => ({ id: String(h), label: `${String(h).padStart(2, "0")}:00` }));

const severityOptions: { id: Severity; label: string }[] = [
  { id: "info", label: "Все, включая информационные" },
  { id: "warning", label: "Предупреждения и критичные" },
  { id: "critical", label: "Только критичные" },
];

const emailModes: { id: Settings["emailMode"]; label: string }[] = [
  { id: "instant", label: "Сразу" },
  { id: "digest", label: "Раз в сутки дайджестом" },
  { id: "off", label: "Не присылать" },
];

export function NotificationsSection({ me }: { me: Me }) {
  return (
    <>
      <SettingsSection manage={can(me, "alerts.manage")} me={me} />
      {can(me, "map.view") && <FacilitySubscriptions />}
      <TelegramSection />
      {can(me, "alerts.own") && (
        <div id="webhooks" tabIndex={-1}>
          <WebhooksSection />
          {can(me, "fleet.manage") && <DispatchHooks />}
        </div>
      )}
    </>
  );
}

function EmailCheck({ me }: { me: Me }) {
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  async function check() {
    setSending(true);
    setMessage("");
    try {
      const res = await fetch("/api/me/test-email", {
        method: "POST",
        headers: { "X-FreightFlow-Action": "personal" },
      });
      setMessage(
        res.ok
          ? "Почтовый сервер принял письмо. Проверьте входящие и папку «Спам»."
          : res.status === 429
            ? "Проверять доставку можно раз в минуту."
            : "Почтовый сервер не принял письмо. Повторите позже или обратитесь к администратору.",
      );
    } catch {
      setMessage("Нет связи с сервером. Повторите позже.");
    } finally {
      setSending(false);
    }
  }
  return (
    <div style={{ overflowWrap: "anywhere" }}>
      <div className={s.row}>
        <Badge tone={me.mailConfigured ? "info" : "warn"}>
          {me.mailConfigured ? "Почта настроена" : "Почта не настроена"}
        </Badge>
        <span>{me.email}</span>
        {me.mailConfigured && (
          <Button size="sm" isDisabled={sending} onPress={() => void check()}>
            <Send size={14} aria-hidden />
            {sending ? "Отправляем…" : "Проверить доставку"}
          </Button>
        )}
      </div>
      <div className="muted" role="status">
        {message ||
          (me.mailConfigured
            ? "Проверочное письмо придёт один раз, даже если уведомления выключены."
            : "Для отправки писем администратору нужно настроить SMTP.")}
      </div>
    </div>
  );
}
function SettingsSection({ manage, me }: { manage: boolean; me: Me }) {
  const qc = useQueryClient();
  const current = $api.useQuery("get", "/me/notification-settings");
  const save = $api.useMutation("put", "/me/notification-settings", {
    onSuccess: (data) => {
      qc.setQueryData(["get", "/me/notification-settings", {}], data);
      toast.success("Настройки уведомлений сохранены");
    },
  });
  const [form, setForm] = useState<Settings | null>(null);
  useEffect(() => {
    if (current.data && !form) {
      setForm(current.data);
    }
  }, [current.data, form]);
  if (!form) {
    return (
      <Section title="Уведомления">
        <Skeleton height={120} />
      </Section>
    );
  }
  const quiet = form.quietFrom !== undefined && form.quietTo !== undefined;
  const set = (patch: Partial<Settings>) => setForm((f) => (f ? { ...f, ...patch } : f));
  return (
    <Section title="Уведомления" description="Алерты остаются в системе. Почта и Telegram зависят от каналов правила.">
      <div className={s.stack}>
        <EmailCheck me={me} />
        <Select
          label="Письма об алертах"
          options={emailModes}
          value={form.emailMode}
          onChange={(v) => set({ emailMode: v as Settings["emailMode"] })}
        />
        {form.emailMode === "digest" && (
          <Select
            label="Час дайджеста (по Москве)"
            options={hours}
            value={String(form.digestHour)}
            onChange={(v) => set({ digestHour: Number(v) })}
          />
        )}
        <Select
          label="Почта и Telegram — для алертов"
          options={severityOptions}
          value={form.minSeverity}
          onChange={(v) => set({ minSeverity: v as Severity })}
        />
        <Switch
          isSelected={quiet}
          onChange={(on) => set(on ? { quietFrom: 22, quietTo: 8 } : { quietFrom: undefined, quietTo: undefined })}
        >
          Тихие часы: некритичные письма и сообщения — после их окончания
        </Switch>
        {quiet && (
          <div className={s.row}>
            <Select
              label="С"
              options={hours}
              value={String(form.quietFrom)}
              onChange={(v) => set({ quietFrom: Number(v) })}
            />
            <Select
              label="До"
              options={hours}
              value={String(form.quietTo)}
              onChange={(v) => set({ quietTo: Number(v) })}
            />
          </div>
        )}
        {manage && (
          <>
            <Switch isSelected={form.subscribeAll} onChange={(v) => set({ subscribeAll: v })}>
              Получать уведомления обо всех алертах системы
            </Switch>
            {form.subscribeAll && (
              <Select
                label="Все алерты — начиная с важности"
                options={severityOptions}
                value={form.subscribeSeverity}
                onChange={(v) => set({ subscribeSeverity: v as Severity })}
              />
            )}
          </>
        )}
        {save.error && (
          <div className="notice notice-error" role="alert">
            {problemMessage(save.error)}
          </div>
        )}
        <div className={s.actions}>
          <Button variant="primary" onPress={() => save.mutate({ body: form })} isDisabled={save.isPending}>
            Сохранить
          </Button>
        </div>
      </div>
    </Section>
  );
}

function TelegramSection() {
  const qc = useQueryClient();
  const status = $api.useQuery("get", "/me/telegram");
  const link = $api.useMutation("post", "/me/telegram/link");
  const unlink = $api.useMutation("delete", "/me/telegram", {
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["get", "/me/telegram"] });
      toast.success("Telegram отвязан");
    },
  });
  // Пока открыт код привязки, состояние перечитывается: бот привязывает чат сам.
  const waiting = !!link.data && !status.data?.bound;
  $api.useQuery("get", "/me/telegram", {}, { enabled: waiting, refetchInterval: 3000 });
  const st = status.data;
  return (
    <Section title="Telegram" description="Оповещения от бота FreightFlow в личный чат.">
      {!st ? (
        <Skeleton height={40} />
      ) : !st.configured ? (
        <p className="muted">Бот не настроен на сервере: администратору нужно задать токен бота.</p>
      ) : st.bound ? (
        <div className={s.twoFactor}>
          <Badge tone="ok">Привязан</Badge>
          <span className={s.grow}>
            {st.username ? `@${st.username}` : "Чат привязан"}
            {st.boundAt ? `, ${dateTime(st.boundAt)}` : ""}
          </span>
          <Button size="sm" onPress={() => unlink.mutate({})} isDisabled={unlink.isPending}>
            Отвязать
          </Button>
        </div>
      ) : link.data ? (
        <div className={s.stack}>
          <p>
            Откройте{" "}
            <a href={link.data.url} target="_blank" rel="noreferrer">
              бота в Telegram
            </a>{" "}
            и нажмите «Старт» — или отправьте боту команду <code>/start {link.data.code}</code>. Код действует до{" "}
            {dateTime(link.data.expiresAt)}.
          </p>
          <p className="muted">Страница обновится, когда бот привяжет чат.</p>
        </div>
      ) : (
        <Button onPress={() => link.mutate({})} isDisabled={link.isPending}>
          <Send size={15} aria-hidden /> Привязать Telegram
        </Button>
      )}
      {(link.error || unlink.error) && (
        <div className="notice notice-error" role="alert">
          {problemMessage(link.error ?? unlink.error)}
        </div>
      )}
    </Section>
  );
}

const deliveryTitle: Record<Schemas["WebhookDelivery"]["status"], string> = {
  pending: "ожидает",
  digest: "в дайджесте",
  sent: "доставлено",
  failed: "ошибка",
  skipped: "пропущено",
};

const deliveryTone: Record<Schemas["WebhookDelivery"]["status"], "ok" | "crit" | "neutral"> = {
  pending: "neutral",
  digest: "neutral",
  sent: "ok",
  failed: "crit",
  skipped: "neutral",
};

function WebhooksSection() {
  const qc = useQueryClient();
  const list = $api.useQuery("get", "/me/webhooks");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["get", "/me/webhooks"] });
    void qc.invalidateQueries({ queryKey: ["fleet-hooks"] });
  };
  const create = $api.useMutation("post", "/me/webhooks");
  const update = $api.useMutation("patch", "/me/webhooks/{webhookId}", { onSuccess: refresh });
  const remove = $api.useMutation("delete", "/me/webhooks/{webhookId}", { onSuccess: refresh });
  const test = $api.useMutation("post", "/me/webhooks/{webhookId}/test", {
    onSuccess: (d) => {
      refresh();
      if (d.status === "sent") {
        toast.success(`Проверка доставлена (${d.responseCode})`);
      } else {
        toast.error(`Проверка не доставлена: ${d.lastError ?? d.responseCode ?? "ошибка"}`);
      }
    },
  });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [log, setLog] = useState<Schemas["Webhook"] | null>(null);
  const error = create.error ?? update.error ?? remove.error ?? test.error;
  return (
    <Section
      title="Вебхуки"
      description="Алерты и изменения смен по HTTPS с подписью HMAC-SHA256."
      flush
      actions={
        <Button size="sm" onPress={() => setAdding(true)} isDisabled={(list.data?.length ?? 0) >= 5}>
          Добавить вебхук
        </Button>
      }
    >
      {list.isPending ? (
        <Skeleton height={60} />
      ) : (list.data ?? []).length === 0 ? (
        <EmptyState illustration="hooks" icon={<WebhookIcon size={20} strokeWidth={1.7} />} title="Вебхуков нет">
          <p>Подключите диспетчерскую, чат или трекер задач.</p>
        </EmptyState>
      ) : (
        <table className={tableClass} aria-label="Вебхуки" data-cards="">
          <thead>
            <tr>
              <th>Вебхук</th>
              <th>Последняя доставка</th>
              <th>Включён</th>
              <th className={cellClass.right}>
                <span className="visually-hidden">Действия</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {(list.data ?? []).map((w) => (
              <tr key={w.id}>
                <td>
                  <div>{w.name}</div>
                  <div className="muted">{w.url}</div>
                </td>
                <td data-label="Последняя доставка">
                  {w.lastStatus ? (
                    <>
                      <Badge tone={deliveryTone[w.lastStatus]}>{deliveryTitle[w.lastStatus]}</Badge> {ago(w.lastAt)}
                    </>
                  ) : (
                    "ещё не было"
                  )}
                </td>
                <td data-label="Включён">
                  <Switch
                    aria-label={`Вебхук «${w.name}» включён`}
                    isSelected={w.enabled}
                    onChange={(enabled) => update.mutate({ params: { path: { webhookId: w.id } }, body: { enabled } })}
                  >
                    <span className="visually-hidden">Включён</span>
                  </Switch>
                </td>
                <td className={cellClass.right}>
                  <span className={s.row}>
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => test.mutate({ params: { path: { webhookId: w.id } } })}
                    >
                      Проверить
                    </Button>
                    <Button size="sm" variant="ghost" onPress={() => setLog(w)}>
                      Журнал
                    </Button>
                    <IconButton
                      label={`Удалить вебхук «${w.name}»`}
                      onPress={() => remove.mutate({ params: { path: { webhookId: w.id } } })}
                    >
                      <Trash2 size={15} />
                    </IconButton>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {error && (
        <div className="notice notice-error" role="alert">
          {problemMessage(error)}
        </div>
      )}

      <Modal
        isOpen={adding}
        onOpenChange={setAdding}
        title="Новый вебхук"
        description="Адрес HTTPS вашей системы. Секрет подписи будет показан один раз."
        actions={
          <>
            <Button variant="ghost" onPress={() => setAdding(false)}>
              Отмена
            </Button>
            <Button
              variant="primary"
              isDisabled={!name.trim() || !url.trim() || create.isPending}
              onPress={() =>
                create.mutate(
                  { body: { name: name.trim(), url: url.trim() } },
                  {
                    onSuccess: (res) => {
                      setAdding(false);
                      setName("");
                      setUrl("");
                      setSecret(res.secret);
                      refresh();
                    },
                  },
                )
              }
            >
              Добавить
            </Button>
          </>
        }
      >
        <TextField label="Название" value={name} onChange={setName} maxLength={100} />
        <TextField label="Адрес" placeholder="https://example.com/freightflow" value={url} onChange={setUrl} />
        {create.error && (
          <div className="notice notice-error" role="alert">
            {problemMessage(create.error)}
          </div>
        )}
      </Modal>

      <Modal
        isOpen={secret !== null}
        onOpenChange={(open) => !open && setSecret(null)}
        title="Секрет подписи"
        description="Сохраните секрет сейчас. Он показан один раз. Подпись в заголовке X-FreightFlow-Signature."
        actions={
          <Button variant="primary" onPress={() => setSecret(null)}>
            Готово
          </Button>
        }
      >
        <div className={s.secret}>
          <code>{secret}</code>
          <CopyValue value={secret ?? ""} compact label="Скопировать" />
        </div>
      </Modal>

      <Modal isOpen={log !== null} onOpenChange={(open) => !open && setLog(null)} title={`Журнал: ${log?.name ?? ""}`}>
        {log && <DeliveryLog id={log.id} />}
      </Modal>
    </Section>
  );
}

function DeliveryLog({ id }: { id: string }) {
  const list = $api.useQuery("get", "/me/webhooks/{webhookId}/deliveries", { params: { path: { webhookId: id } } });
  if (list.isPending) {
    return <Skeleton height={60} />;
  }
  if ((list.data ?? []).length === 0) {
    return <p className="muted">Доставок ещё не было.</p>;
  }
  return (
    <table className={tableClass} aria-label="Доставки вебхука" data-cards="">
      <thead>
        <tr>
          <th>Событие</th>
          <th>Статус</th>
          <th className={cellClass.right}>Ответ</th>
          <th>Когда</th>
        </tr>
      </thead>
      <tbody>
        {(list.data ?? []).map((d) => (
          <tr key={d.id}>
            <td>{d.event}</td>
            <td data-label="Статус">
              <Badge tone={deliveryTone[d.status]}>{deliveryTitle[d.status]}</Badge>
              {d.lastError && <div className="muted">{d.lastError}</div>}
            </td>
            <td data-label="Ответ" className={cellClass.right}>
              {d.responseCode ?? "—"}
            </td>
            <td data-label="Когда">{dateTime(d.sentAt ?? d.createdAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Subscription = { Space: string; Hook: string; Team: string; Name: string; Enabled: boolean };
async function subscriptions(value?: Subscription): Promise<Subscription[]> {
  const res = await fetch(
    "/api/dispatch-hooks",
    value
      ? {
          method: "POST",
          headers: { "X-FreightFlow-Action": "personal", "Content-Type": "application/json" },
          body: JSON.stringify({ Space: value.Space, Hook: value.Hook, Enabled: !value.Enabled }),
        }
      : {},
  );
  if (!res.ok) throw new Error("Проверьте доступ к пространству и повторите.");
  return res.json();
}
function DispatchHooks() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["fleet-hooks"], queryFn: () => subscriptions() });
  const change = useMutation({
    mutationFn: subscriptions,
    onSuccess: (items) => qc.setQueryData(["fleet-hooks"], items),
  });
  if (list.isError) return <Button onPress={() => void list.refetch()}>Повторить загрузку подписок автопарка</Button>;
  if (!list.data?.length) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <Section
        title="Изменения смен автопарка"
        description="Для своих пространств выберите получателя событий. Включённый вебхук отправит код пространства, дату, действие и номер редакции. Для получения заказов системе учёта потребуется отдельный токен."
      >
        {list.data.map((v) => (
          <div key={v.Space + v.Hook} style={{ paddingBlock: 6 }}>
            <Switch isSelected={v.Enabled} isDisabled={change.isPending} onChange={() => change.mutate(v)}>
              {v.Team} → {v.Name}
            </Switch>
          </div>
        ))}
        {change.error && <p role="alert">{change.error.message}</p>}
      </Section>
    </div>
  );
}
