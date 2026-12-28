import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { $api } from "@/shared/api/client";
import { can, isDriverOnly, type Me, useMe } from "@/shared/auth";
import { roleTitle } from "@/shared/names";
import { clearRecent } from "@/shared/search";
import type { Theme } from "@/shared/theme";
import { themeOptions, useThemePreference } from "@/shared/themePreference";
import { Badge, Button, Checkbox, Modal, PageHeader, Section, Select } from "@/shared/ui";
import { applyServerErrors, FormTextField } from "@/shared/ui/form";
import { toast } from "@/shared/ui/toast";
import { useWorkspace } from "@/shared/workspace";
import { NotificationsSection } from "./NotificationsSection";
import s from "./profile.module.css";
import { TokensSection } from "./TokensSection";

export function ProfilePage() {
  const me = useMe();
  const hash = useRouterState({ select: (state) => state.location.hash });
  const userId = me.data?.id;
  useEffect(() => {
    if (!userId || !hash) return;
    const target = document.getElementById(hash);
    const parts = target?.closest("main");
    if (!parts || !target || !target.matches("#personal,#appearance,#security,#notifications,#tokens,#webhooks"))
      return;
    // Пока загружаются настройки выше выбранного раздела, его положение меняется.
    const align = () => target.scrollIntoView({ block: "start", behavior: "instant" });
    target.focus({ preventScroll: true });
    const observer = new ResizeObserver(align);
    if (parts.firstElementChild) observer.observe(parts.firstElementChild);
    align();
    const events = ["pointerdown", "wheel", "keydown", "touchstart"] as const;
    function stop() {
      observer.disconnect();
      for (const event of events) window.removeEventListener(event, stop);
      window.clearTimeout(timer);
    }
    const timer = window.setTimeout(stop, 4000);
    for (const event of events) window.addEventListener(event, stop, { passive: true });
    return stop;
  }, [userId, hash]);
  if (!me.data) {
    return null;
  }
  const driverOnly = isDriverOnly(me.data);
  return (
    <div className={s.page}>
      <PageHeader illustration="passport" title="Профиль" subtitle={me.data.email} />
      <nav className={s.jump} aria-label="Разделы профиля">
        {[
          ["personal", "Личные данные"],
          ["appearance", "Оформление"],
          ["security", "Пароль и 2FA"],
          ...(!driverOnly ? [["notifications", "Уведомления"]] : []),
          ...(can(me.data, "tokens.own") ? [["tokens", "Токены API"]] : []),
        ].map(([id, title]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              const el = document.getElementById(id ?? "");
              el?.focus({ preventScroll: true });
              el?.scrollIntoView();
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      <div className={s.parts}>
        <div id="personal" tabIndex={-1}>
          <ProfileSection me={me.data} />
        </div>
        <div id="appearance" tabIndex={-1}>
          <AppearanceSection />
          <DeviceOptions id={me.data.id} driverOnly={driverOnly} />
        </div>
        <div id="security" tabIndex={-1}>
          <PasswordSection />
          <TwoFactorSection me={me.data} />
        </div>
        {!driverOnly && (
          <div id="notifications" tabIndex={-1}>
            <NotificationsSection me={me.data} />
          </div>
        )}
        {can(me.data, "tokens.own") && (
          <div id="tokens" tabIndex={-1}>
            <TokensSection me={me.data} />
          </div>
        )}
      </div>
    </div>
  );
}

const profileSchema = z.object({
  name: z.string().trim().min(1, "Укажите имя").max(200, "Не длиннее 200 символов"),
});

function ProfileSection({ me }: { me: Me }) {
  const qc = useQueryClient();
  const form = useForm({ resolver: zodResolver(profileSchema), defaultValues: { name: me.name } });
  const update = $api.useMutation("patch", "/me", {
    onSuccess: (data) => {
      qc.setQueryData(["get", "/me", {}], data);
      form.reset({ name: data.name });
      toast.success("Имя сохранено");
    },
    onError: (e) => applyServerErrors(form.setError, e),
  });

  return (
    <Section title="Личные данные">
      <form className={s.form} onSubmit={form.handleSubmit((v) => update.mutate({ body: v }))} noValidate>
        <FormTextField control={form.control} name="name" label="Имя" autoComplete="name" />
        <div className="field">
          <span className="label">Роли</span>
          <div className={s.badges}>
            {me.roles.map((r) => (
              <Badge key={r} tone="info" plain>
                {roleTitle(r)}
              </Badge>
            ))}
          </div>
        </div>
        <div className={s.actions}>
          <Button type="submit" isDisabled={!form.formState.isDirty || update.isPending}>
            Сохранить
          </Button>
        </div>
      </form>
    </Section>
  );
}

function AppearanceSection() {
  const { theme, change } = useThemePreference();
  return (
    <Section title="Оформление" description="Тема профиля действует на всех устройствах.">
      <div className={s.form}>
        <Select label="Тема" options={themeOptions} value={theme} onChange={(id) => change(id as Theme)} />
      </div>
    </Section>
  );
}

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Введите текущий пароль"),
    newPassword: z.string().min(12, "Не менее 12 символов").max(128, "Не длиннее 128 символов"),
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { path: ["confirm"], message: "Пароли не совпадают" });

function PasswordSection() {
  const form = useForm({
    resolver: zodResolver(passwordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirm: "" },
  });
  const change = $api.useMutation("post", "/me/password", {
    onSuccess: () => {
      form.reset();
      toast.success("Пароль изменён. Другие сеансы завершены.");
    },
    onError: (e) => applyServerErrors(form.setError, e, { password: "currentPassword" }),
  });

  return (
    <Section title="Пароль" description="После смены пароля другие сеансы завершаются.">
      <form
        className={s.form}
        onSubmit={form.handleSubmit((v) =>
          change.mutate({ body: { currentPassword: v.currentPassword, newPassword: v.newPassword } }),
        )}
        noValidate
      >
        <FormTextField
          control={form.control}
          name="currentPassword"
          label="Текущий пароль"
          type="password"
          autoComplete="current-password"
        />
        <FormTextField
          control={form.control}
          name="newPassword"
          label="Новый пароль"
          type="password"
          autoComplete="new-password"
          description="Не менее 12 символов"
        />
        <FormTextField
          control={form.control}
          name="confirm"
          label="Повторите новый пароль"
          type="password"
          autoComplete="new-password"
        />
        <div className={s.actions}>
          <Button type="submit" isDisabled={change.isPending}>
            Сменить пароль
          </Button>
        </div>
      </form>
    </Section>
  );
}

function TwoFactorSection({ me }: { me: Me }) {
  const [disabling, setDisabling] = useState(false);
  const mandatory = can(me, "users.manage");

  return (
    <Section
      title="Двухфакторная защита"
      description="Код из приложения-аутентификатора при входе. Резервные коды выдаются при подключении."
    >
      <div className={s.twoFactor}>
        {me.totpEnabled ? (
          <>
            <ShieldCheck size={20} strokeWidth={1.7} className={s.ok} aria-hidden />
            <div className={s.grow}>
              <Badge tone="ok">Включена</Badge>
              {mandatory && <p className="field-hint">Для администраторов защита обязательна.</p>}
            </div>
            {!mandatory && (
              <Button variant="ghost" onPress={() => setDisabling(true)}>
                Отключить
              </Button>
            )}
          </>
        ) : (
          <>
            <ShieldOff size={20} strokeWidth={1.7} className={s.muted} aria-hidden />
            <div className={s.grow}>
              <Badge tone="neutral">Не подключена</Badge>
            </div>
            <a className="btn btn-primary" href="/setup-2fa?next=/profile">
              Подключить
            </a>
          </>
        )}
      </div>
      <DisableTwoFactor isOpen={disabling} onClose={() => setDisabling(false)} />
    </Section>
  );
}

const confirmSchema = z.object({ password: z.string().min(1, "Введите пароль") });

function DisableTwoFactor({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const form = useForm({ resolver: zodResolver(confirmSchema), defaultValues: { password: "" } });
  const disable = $api.useMutation("delete", "/me/totp", {
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["get", "/me"] });
      toast.success("Двухфакторная защита отключена");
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
      title="Отключить двухфакторную защиту"
      description="Вход станет возможен только по паролю. Резервные коды будут удалены."
    >
      <form onSubmit={form.handleSubmit((v) => disable.mutate({ body: v }))} noValidate>
        <FormTextField
          control={form.control}
          name="password"
          label="Пароль"
          type="password"
          autoComplete="current-password"
          autoFocus
        />
        <div className={s.modalActions}>
          <Button variant="ghost" onPress={close}>
            Отмена
          </Button>
          <Button type="submit" variant="danger" isDisabled={disable.isPending}>
            Отключить защиту
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function DeviceOptions({ id, driverOnly }: { id: string; driverOnly: boolean }) {
  const { prefs, change, reset } = useWorkspace(id);
  return (
    <Section title="Рабочее пространство" description="Только для вашего аккаунта в этом браузере. Сразу после выбора.">
      <div className={s.prefs}>
        {!driverOnly && (
          <Select
            label="Интервалы в таблицах"
            options={[
              { id: "standard", label: "Обычные" },
              { id: "relaxed", label: "Увеличенные" },
            ]}
            value={prefs.density}
            onChange={(density) => change({ density })}
          />
        )}
        <Checkbox isSelected={prefs.fold} onChange={(fold) => change({ fold })}>
          Сворачивать меню на ПК при входе
        </Checkbox>
        <Checkbox isSelected={prefs.motion} onChange={(motion) => change({ motion })}>
          Сократить анимации интерфейса
        </Checkbox>
        {!driverOnly && (
          <Checkbox isSelected={prefs.history} onChange={(history) => change({ history })}>
            Запоминать недавние запросы
          </Checkbox>
        )}
        <div className={s.jump}>
          {!driverOnly && (
            <Button
              onPress={() => {
                if (clearRecent(id)) toast.success("История поиска очищена");
                else toast.error("Не удалось очистить историю");
              }}
            >
              Очистить историю поиска
            </Button>
          )}
          <Button onPress={reset}>Сбросить настройки устройства</Button>
        </div>
      </div>
    </Section>
  );
}
