import { useState } from "react";
import { useCompact } from "@/shared/useCompact";

/** Панели не закрывают карту при открытии. Выбор сохраняется отдельно для каждой ширины. */
export function useMapOverlay() {
  const size = useCompact() ? "compact" : "wide";
  const [expanded, setExpanded] = useState({ compact: false, wide: false });
  return [expanded[size], () => setExpanded((prev) => ({ ...prev, [size]: !prev[size] }))] as const;
}
