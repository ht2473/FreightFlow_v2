import { useState } from "react";
import { useCompact } from "@/shared/useCompact";

/** Панели открываются независимо на телефоне и на широком экране. */
export function useMapOverlay(wideOpen = false) {
  const size = useCompact() ? "compact" : "wide";
  const [expanded, setExpanded] = useState({ compact: false, wide: wideOpen });
  return [expanded[size], () => setExpanded((prev) => ({ ...prev, [size]: !prev[size] }))] as const;
}
