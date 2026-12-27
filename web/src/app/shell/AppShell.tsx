import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Check,
  CircleHelp,
  Compass,
  LogOut,
  Menu as MenuIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  User,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  Button as AriaButton,
  Dialog,
  DialogTrigger,
  Menu,
  MenuItem,
  MenuTrigger,
  Modal,
  ModalOverlay,
  Popover,
  Separator,
} from "react-aria-components";
import { navGroups, titleFor } from "@/app/nav";
import { useServerDataSync } from "@/shared/api/events";
import { can, initials, isDriverOnly, useMe } from "@/shared/auth";
import { roleTitle } from "@/shared/names";

import { themeOptions, useThemePreference, useThemeSync } from "@/shared/themePreference";
import { IconButton, menuItemClass, menuSeparatorClass, popoverClass } from "@/shared/ui";
import { ToastRegion } from "@/shared/ui/toast";
import { useCompact } from "@/shared/useCompact";
import { useWorkspace } from "@/shared/workspace";
import { BackControl } from "./BackControl";
import { CommandPalette, useCommandPalette } from "./CommandPalette";
import { NotificationBell } from "./NotificationBell";
import s from "./shell.module.css";
import { startTour, Tour } from "./Tour";

/** Оболочка рабочего пространства: меню разделов, верхняя строка, содержимое. */
export function AppShell() {
  // Меняем размеры рабочей области вместе со страницей, когда её модуль уже загружен.
  const pathname = useRouterState({ select: (st) => st.matches.at(-1)?.pathname ?? st.location.pathname });
  // Страница печати отчёта — без меню, шапки и событий: её печатает служба pdf.
  if (pathname.startsWith("/print/")) {
    return <Outlet />;
  }
  return <Workspace pathname={pathname} />;
}

function Workspace({ pathname }: { pathname: string }) {
  const me = useMe();
  const notice = useQuery({
    // Загружаем объявление одновременно с профилем, до первой разметки страницы.
    queryKey: ["workspace-notice"],
    enabled: !me.isError,
    staleTime: 30000,
    refetchInterval: 60000,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/system/notice", { signal, cache: "no-store" });
      if (!response.ok) throw Error();
      return (await response.json()) as { Announcement: string; Incidents: number };
    },
  });
  const title = titleFor(pathname);
  const driverOnly = isDriverOnly(me.data);
  const palette = useCommandPalette(!driverOnly);
  useThemeSync();
  const compact = useCompact();
  const [folded, setFolded] = useState(false);
  const { prefs } = useWorkspace(me.data?.id);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-motion-off", prefs.motion);
    return () => document.documentElement.removeAttribute("data-motion-off");
  }, [prefs.motion]);
  useEffect(() => setFolded(prefs.fold), [prefs.fold]);
  const NavIcon = folded ? PanelLeftOpen : PanelLeftClose;

  useEffect(() => {
    document.title = `${title} — FreightFlow`;
  }, [title]);

  if (me.isPending) {
    return <div className={s.loading}>Загрузка…</div>;
  }
  if (me.isError || !me.data) {
    return (
      <div className={s.loading}>
        <div role="alert">
          <p>Не удалось загрузить профиль.</p>
          <button className="btn" type="button" onClick={() => void me.refetch()}>
            Повторить
          </button>{" "}
          <a className="btn" href="/login">
            Ко входу
          </a>
        </div>
      </div>
    );
  }
  const user = me.data;
  if (driverOnly && pathname !== "/driver" && pathname !== "/profile") {
    return <Navigate to="/driver" replace />;
  }
  const role = user.roles[0] ? roleTitle(user.roles[0]) : "";
  // Разделы с картой во всю высоту рабочей области.
  // Страницы с картой во всю высоту: карта, маршруты, конструктор и результаты сценария, оценка локации.
  const fullBleed =
    pathname.startsWith("/map") ||
    pathname === "/network" ||
    pathname.startsWith("/scenarios/") ||
    pathname.startsWith("/alerts/rules/") ||
    pathname.startsWith("/site-selection");

  const navigation = (close?: () => void) => (
    <aside className={s.sidebar}>
      {close && (
        <div className={s.closeNav}>
          <IconButton label="Закрыть меню" onPress={close}>
            <X size={20} />
          </IconButton>
        </div>
      )}
      <Link to={driverOnly ? "/driver" : "/dashboard"} className={s.brand} onClick={close}>
        <span className={s.brandMark} aria-hidden />
        <span className={s.brandText}>FreightFlow</span>
      </Link>
      <nav className={s.nav} aria-label="Разделы">
        {navGroups.map((g) => {
          const items = g.items.filter((it) => can(user, it.permission));
          if (items.length === 0) {
            return null;
          }
          return (
            <div key={g.title}>
              <div className={s.groupTitle}>{g.title}</div>
              {items.map((it) => (
                <Link key={it.to} to={it.to} className={s.navLink} onClick={close} title={it.title}>
                  <it.icon size={17} strokeWidth={1.7} aria-hidden />
                  <span className={s.navLabel}>{it.title}</span>
                </Link>
              ))}
            </div>
          );
        })}
      </nav>
      <Link to="/profile" className={s.user} onClick={close}>
        <Avatar name={user.name} />
        <span className={s.userText}>
          <span className={s.userName}>{user.name}</span>
          <span className={s.userRole}>{role}</span>
        </span>
      </Link>
    </aside>
  );

  return (
    <div className={s.app} data-density={prefs.density} data-reduce-motion={prefs.motion}>
      <a className={s.skip} href="#content">
        К содержанию
      </a>
      {!compact && !folded && navigation()}
      <div className={s.main}>
        <header className={s.topbar}>
          {!compact && (
            <IconButton
              label={folded ? "Развернуть меню разделов" : "Свернуть меню разделов"}
              onPress={() => setFolded(!folded)}
            >
              <NavIcon size={19} />
            </IconButton>
          )}
          {compact && (
            <DialogTrigger>
              <AriaButton className={s.navTrigger} aria-label="Открыть меню разделов">
                <MenuIcon size={22} aria-hidden />
              </AriaButton>
              <ModalOverlay isDismissable className={s.navOverlay}>
                <Modal className={s.navModal}>
                  <Dialog aria-label="Меню разделов" className={s.navDialog}>
                    {({ close }) => navigation(close)}
                  </Dialog>
                </Modal>
              </ModalOverlay>
            </DialogTrigger>
          )}
          <BackControl />
          <div className={s.crumb}>
            {!compact && <span>Москва / </span>}
            <b>{compact && pathname === "/forecasting" ? "Прогнозы" : title}</b>
          </div>
          {!driverOnly && (
            <AriaButton
              aria-label={compact ? "Поиск по системе" : "Поиск по системе Ctrl K"}
              aria-keyshortcuts="Control+k Meta+k"
              className={s.search}
              onPress={() => palette.setOpen(true)}
            >
              <Search size={15} aria-hidden />
              <span className={s.searchLabel}>Поиск по системе</span> <kbd>Ctrl K</kbd>
            </AriaButton>
          )}
          {driverOnly ? <span className={s.pushMenu} /> : <NotificationBell />}
          <UserMenu name={user.name} driverOnly={driverOnly} />
        </header>
        {!notice.isError &&
          notice.data &&
          (notice.data.Announcement || (notice.data.Incidents > 0 && can(user, "audit.view"))) && (
            <div className={s.notice} role="status">
              {notice.data.Announcement}
              {notice.data.Incidents > 0 &&
                can(user, "audit.view") &&
                (pathname === "/admin/system" ? (
                  <span>Система · требуют внимания {notice.data.Incidents}</span>
                ) : (
                  <Link to="/admin/system">Система · требуют внимания {notice.data.Incidents} →</Link>
                ))}
            </div>
          )}
        <main id="content" tabIndex={-1} className={fullBleed ? s.contentFull : s.content}>
          <Outlet />
        </main>
      </div>
      {!driverOnly && <CommandPalette me={user} isOpen={palette.isOpen} onOpenChange={palette.setOpen} />}
      <ToastRegion />
      {!driverOnly && <ServerSync />}
      {!driverOnly && <Tour />}
    </div>
  );
}

/**
 * Кружок с инициалами. Буквы выводятся из атрибута через CSS: в доступное имя ссылки или кнопки
 * они не попадают, и в обоих местах оболочки выравниваются одинаково.
 */
function Avatar({ name }: { name: string }) {
  return <span className={s.avatar} data-initials={initials(name)} aria-hidden />;
}

function UserMenu({ name, driverOnly }: { name: string; driverOnly: boolean }) {
  const { theme, change } = useThemePreference();
  const navigate = useNavigate();

  const onAction = (key: React.Key) => {
    const k = String(key);
    if (k === "logout") {
      void logout();
      return;
    }
    if (k === "profile") {
      void navigate({ to: "/profile" });
      return;
    }
    if (k === "help") {
      // Справка — серверные страницы вне приложения.
      window.location.assign("/help/guide");
      return;
    }
    if (k === "tour") {
      startTour();
      return;
    }
    const t = themeOptions.find((x) => x.id === k);
    if (t) {
      change(t.id);
    }
  };

  return (
    <MenuTrigger>
      <AriaButton className={s.menuTrigger} aria-label="Меню пользователя">
        <Avatar name={name} />
      </AriaButton>
      <Popover className={`${popoverClass} ${s.userPopover}`} placement="bottom end" containerPadding={12} offset={6}>
        <Menu onAction={onAction} aria-label="Меню пользователя">
          <MenuItem id="profile" className={menuItemClass}>
            <User size={15} aria-hidden /> Профиль
          </MenuItem>
          <MenuItem id="help" className={menuItemClass}>
            <CircleHelp size={15} aria-hidden /> Справка
          </MenuItem>
          {!driverOnly && (
            <MenuItem id="tour" className={menuItemClass}>
              <Compass size={15} aria-hidden /> Знакомство с системой
            </MenuItem>
          )}
          <Separator className={menuSeparatorClass} />
          {themeOptions.map((t) => (
            <MenuItem key={t.id} id={t.id} className={menuItemClass}>
              <span style={{ width: 15, display: "inline-grid" }}>
                {theme === t.id && <Check size={15} aria-hidden />}
              </span>
              {t.id === "system" ? t.label : `${t.label} тема`}
            </MenuItem>
          ))}
          <Separator className={menuSeparatorClass} />
          <MenuItem id="logout" className={menuItemClass}>
            <LogOut size={15} aria-hidden /> Выйти
          </MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}

async function logout() {
  await fetch("/logout", { method: "POST", credentials: "same-origin", redirect: "manual" });
  window.location.assign("/login");
}

/** Подписка на события сервера — только для вошедшего пользователя (поток требует входа). */
function ServerSync() {
  useServerDataSync();
  return null;
}
