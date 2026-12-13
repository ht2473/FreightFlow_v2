import { useSyncExternalStore } from "react";

// Тот же порог, что у панелей карты и меню приложения.
const compact = window.matchMedia?.("(max-width: 900px)");

function subscribe(update: () => void) {
  compact?.addEventListener("change", update);
  return () => compact?.removeEventListener("change", update);
}

export function useCompact() {
  return useSyncExternalStore(subscribe, () => compact?.matches ?? false);
}
