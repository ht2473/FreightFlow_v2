import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Clock, Search, User, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Autocomplete,
  Dialog,
  Header,
  Input,
  Menu,
  MenuItem,
  MenuSection,
  Modal,
  ModalOverlay,
  SearchField,
} from "react-aria-components";
import { type NavItem, navGroups } from "@/app/nav";
import { $api } from "@/shared/api/client";
import { can, type Me } from "@/shared/auth";
import { groupHits, type Hit, kindIcons, kindTitles, loadRecent, pushRecent, type Recent } from "@/shared/search";
import { IconButton } from "@/shared/ui";
import { useDebounced } from "@/shared/useDebounced";
import s from "./palette.module.css";
import { useOpenHit } from "./useOpenHit";

interface Command {
  keywords?: string;
  id: string;
  title: string;
  icon: NavItem["icon"];
}

const hitKey = (h: Hit) => `hit:${h.kind}:${h.ref}`;
const normalize = (v: string) => v.toLowerCase().replaceAll("ё", "е");

/**
 * Палитра (Ctrl K): разделы и команды, подсказки поиска по группам (объекты, территории, улицы,
 * адреса, акты…), недавнее, переход ко всем результатам.
 */
export function CommandPalette({
  me,
  isOpen,
  onOpenChange,
}: {
  me: Me;
  isOpen: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const navigate = useNavigate();
  const openHit = useOpenHit();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 120);
  const [recent, setRecent] = useState<Recent[]>([]);
  useEffect(() => {
    if (isOpen) {
      setText("");
      setRecent(loadRecent(me.id));
    }
  }, [isOpen, me.id]);

  const searching = q.length >= 2 && can(me, "map.view");
  const suggest = $api.useQuery(
    "get",
    "/search/suggest",
    { params: { query: { q, limit: 10 } } },
    {
      enabled: isOpen && searching,
      staleTime: 30_000,
    },
  );
  // После очистки поля сразу показываем историю, даже если предыдущий запрос ещё выполняется.
  const hits = searching && q === text.trim() ? (suggest.data ?? []) : [];

  const synonyms: Record<string, string> = {
    "/dashboard": "сводка показатели виджеты",
    "/map": "слои измерить расстояние полигон карта москвы",
    "/facilities": "реестр склад терминал объекты логистики",
    "/network": "маршруты грузовик изохроны время пути",
    "/regulation": "пропуск въезд ограничения правила мкад ттк",
    "/scenarios": "сравнить перекрытия что если",
    "/data": "загрузки свежесть обновление",
    "/admin/users": "учетные записи приглашение сотрудники",
    "/admin/audit": "логи история ошибки очередь события",
    "/site-selection": "поиск площадки критерии веса",
  };
  const commands: Command[] = [
    ...navGroups.flatMap((g) =>
      g.items
        .filter((it) => can(me, it.permission))
        .map((it) => ({ id: `nav:${it.to}`, title: it.title, keywords: synonyms[it.to] ?? "", icon: it.icon })),
    ),
    ...(can(me, "map.view")
      ? [
          {
            id: "deep:/search?batch=xlsx",
            title: "Адреса из Excel",
            keywords: "проверка адресов xlsx список загрузить файл",
            icon: Search,
          },
        ]
      : []),
    { id: "nav:/profile", title: "Профиль", keywords: "аккаунт личные данные имя", icon: User },
    {
      id: "deep:/profile#appearance",
      title: "Оформление и настройки",
      keywords: "тема темная светлая история поиска анимации",
      icon: User,
    },
    {
      id: "deep:/profile#security",
      title: "Пароль и двухфакторная защита",
      keywords: "безопасность сменить пароль 2fa",
      icon: User,
    },
    { id: "deep:/profile#notifications", title: "Настройки уведомлений", keywords: "вебхуки доставка", icon: User },
    ...(can(me, "tokens.own") ? [{ id: "deep:/profile#tokens", title: "Токены API", icon: User }] : []),
    { id: "deep:/help/guide", title: "Справка", keywords: "помощь инструкция", icon: Search },
    ...(can(me, "analytics.view")
      ? [
          {
            id: "nav:/analytics/methods",
            title: "Методики показателей",
            keywords: "формулы расчет индексов",
            icon: Search,
          },
          { id: "deep:/analytics?tab=indexes", title: "Индексы и веса", icon: Search },
          { id: "deep:/analytics?tab=series", title: "Ряды и прогнозы", keywords: "графики динамика", icon: Search },
          { id: "deep:/analytics?tab=spatial", title: "Пространственный анализ", icon: Search },
        ]
      : []),
  ];
  const needle = normalize(text.trim());
  const matched = needle
    ? commands
        .filter((c) =>
          needle.split(/\s+/).every((word) => normalize(c.title + " " + (c.keywords ?? "")).includes(word)),
        )
        .sort((a, b) => Number(normalize(b.title).startsWith(needle)) - Number(normalize(a.title).startsWith(needle)))
    : commands;

  const close = () => onOpenChange(false);
  const onAction = (key: string) => {
    close();
    if (key === "all") {
      pushRecent(me.id, { q: text.trim() });
      void navigate({ to: "/search", search: { q: text.trim() } });
      return;
    }
    if (key.startsWith("deep:")) {
      const path = key.slice(5);
      if (path.startsWith("/profile#") && location.pathname === "/profile") {
        requestAnimationFrame(() => document.getElementById(path.slice(9))?.scrollIntoView());
      } else window.location.assign(path);
      return;
    }
    if (key.startsWith("nav:")) {
      void navigate({ to: key.slice(4) });
      return;
    }
    if (key.startsWith("q:")) {
      void navigate({ to: "/search", search: { q: key.slice(2) } });
      return;
    }
    const hit = [...hits, ...recent.flatMap((r) => (r.hit ? [r.hit] : []))].find((h) => hitKey(h) === key);
    if (hit) {
      pushRecent(me.id, { hit });
      void openHit(hit);
    }
  };

  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={onOpenChange} isDismissable className={s.overlay}>
      <Modal className={s.modal}>
        <Dialog className={s.dialog} aria-label="Палитра команд">
          <div className={s.close}>
            <IconButton label="Закрыть поиск" onPress={close}>
              <X size={18} />
            </IconButton>
          </div>
          <Autocomplete inputValue={text} onInputChange={setText}>
            <SearchField aria-label="Команда или раздел" className={s.field} autoFocus>
              <Search size={16} aria-hidden />
              <Input placeholder="Объект, адрес, улица, район, акт или раздел" className={s.input} />
            </SearchField>
            <Menu
              className={s.menu}
              aria-label="Результаты"
              onAction={(key) => onAction(String(key))}
              renderEmptyState={() => (
                <div className={s.empty}>{suggest.isFetching ? "Поиск…" : "Ничего не найдено"}</div>
              )}
            >
              {!needle && recent.length > 0 && (
                <MenuSection className={s.section}>
                  <Header className={s.header}>Недавнее</Header>
                  {recent.map((r) =>
                    r.hit ? (
                      <MenuItem key={hitKey(r.hit)} id={hitKey(r.hit)} textValue={r.hit.title} className={s.item}>
                        <Clock size={16} strokeWidth={1.7} aria-hidden />
                        <span className={s.itemText}>{r.hit.title}</span>
                        <span className={s.itemNote}>{kindTitles[r.hit.kind]}</span>
                      </MenuItem>
                    ) : (
                      <MenuItem key={`q:${r.q}`} id={`q:${r.q}`} textValue={r.q} className={s.item}>
                        <Clock size={16} strokeWidth={1.7} aria-hidden />
                        <span className={s.itemText}>{r.q}</span>
                        <span className={s.itemNote}>Запрос</span>
                      </MenuItem>
                    ),
                  )}
                </MenuSection>
              )}
              {matched.length > 0 && (
                <MenuSection className={s.section}>
                  <Header className={s.header}>Разделы</Header>
                  {matched.map((c) => (
                    <MenuItem key={c.id} id={c.id} textValue={c.title} className={s.item}>
                      <c.icon size={16} strokeWidth={1.7} aria-hidden />
                      {c.title}
                    </MenuItem>
                  ))}
                </MenuSection>
              )}
              {groupHits(hits).map((g) => {
                const Icon = kindIcons[g.kind];
                return (
                  <MenuSection key={g.kind} className={s.section}>
                    <Header className={s.header}>{kindTitles[g.kind]}</Header>
                    {g.hits.map((h) => (
                      <MenuItem key={hitKey(h)} id={hitKey(h)} textValue={h.title} className={s.item}>
                        <Icon size={16} strokeWidth={1.7} aria-hidden />
                        <span className={s.itemText}>{h.title}</span>
                        {h.subtitle && <span className={s.itemNote}>{h.subtitle}</span>}
                      </MenuItem>
                    ))}
                  </MenuSection>
                );
              })}
              {searching && q === text.trim() && (
                <MenuSection className={s.section}>
                  <Header className={s.header}>
                    {suggest.isError ? "Подсказки недоступны. Откройте полный поиск" : "Поиск"}
                  </Header>
                  <MenuItem id="all" textValue={`Все результаты по «${text.trim()}»`} className={s.item}>
                    <ArrowRight size={16} strokeWidth={1.7} aria-hidden />
                    Все результаты по «{text.trim()}»
                  </MenuItem>
                </MenuSection>
              )}
            </Menu>
          </Autocomplete>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

/** Открытие палитры по Ctrl K / ⌘K. */
export function useCommandPalette(enabled = true) {
  const [isOpen, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
  return { isOpen, setOpen };
}
