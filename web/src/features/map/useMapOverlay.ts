import { useState } from "react";
import { useCompact } from "@/shared/useCompact";

/** Панели не закрывают карту на телефоне. Выбор сохраняется отдельно для каждой ширины. */
export function useMapOverlay({ openOnDesktop = false } = {}) {
  const size = useCompact() ? "compact" : "wide";
  const [expanded, setExpanded] = useState({ compact: false, wide: openOnDesktop });
  return [expanded[size], () => setExpanded((prev) => ({ ...prev, [size]: !prev[size] }))] as const;
}
