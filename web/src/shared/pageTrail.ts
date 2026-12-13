import { type HistoryLocation, type RouterHistory, useLocation, useRouter } from "@tanstack/react-router";
import { useLayoutEffect, useState } from "react";

type Entry = { path: string; card: boolean; values: Map<string, unknown> };

// Только внутренние переходы текущей вкладки. При новом переходе вперёд старая
// ветка больше недоступна. Сохраняем настройки интерфейса, без данных ответов API.
export function createTrail() {
  const entries = new Map<number, Entry>();
  function visit(location: HistoryLocation, push: boolean) {
    const index = location.state.__TSR_index;
    const path = location.pathname;
    for (const key of entries.keys()) {
      if ((push && key >= index) || Math.abs(key - index) > 24) entries.delete(key);
    }
    const card = (path === "/map" || path === "/facilities") && new URLSearchParams(location.search).has("open");
    const current = entries.get(index);
    if (current?.path === path) {
      current.card = card;
      return;
    }
    const prev = entries.get(index - 1);
    // Боковая карточка и список под ней используют одни и те же фильтры.
    const shared = prev?.path === path && (path === "/map" || path === "/facilities");
    entries.set(index, { path, card, values: shared ? prev.values : new Map() });
  }
  return {
    track(history: RouterHistory) {
      visit(history.location, false);
      return history.subscribe(({ location, action }) => visit(location, action.type === "PUSH"));
    },
    at: (index: number) => entries.get(index),
    previous(index: number, path: string) {
      let i = index - 1;
      while (entries.get(i)?.path === path && !entries.get(i)?.card) i--;
      const prev = entries.get(i);
      if (
        !prev ||
        prev.path === "/" ||
        prev.path.startsWith("/print/") ||
        prev.path === "/scenarios/new" ||
        prev.path.startsWith("/alerts/rules/")
      )
        return;
      return { path: prev.path, card: prev.card, delta: i - index };
    },
  };
}

export const trail = createTrail();

export function usePageState<T>(key: string, initial: T | (() => T)) {
  const router = useRouter();
  const [values] = useState(() => trail.at(router.history.location.state.__TSR_index)?.values);
  const state = useState<T>(() =>
    values?.has(key) ? (values.get(key) as T) : typeof initial === "function" ? (initial as () => T)() : initial,
  );
  const [value] = state;
  useLayoutEffect(() => {
    values?.set(key, value);
  }, [values, key, value]);
  return state;
}

export function useCloseCard(fallback: () => void) {
  const router = useRouter();
  const index = useLocation({ select: (l) => l.state.__TSR_index });
  return () => {
    const current = router.history.location;
    if (current.state.__TSR_index === index && current.pathname === trail.at(index - 1)?.path) {
      router.history.back();
    } else fallback();
  };
}
