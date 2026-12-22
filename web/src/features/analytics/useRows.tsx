import { Map as MapIcon } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/shared/ui";
import { RowsToggle } from "@/shared/ui/RowsToggle";
import { useCompact } from "@/shared/useCompact";
import s from "./analytics.module.css";

/** Когда карта находится под рейтингом, до неё можно перейти до раскрытия всех строк. */
export function useRows<T>(rows: T[]) {
  const [all, setAll] = useState(false);
  const first = useCompact() ? 10 : 30;
  const mapId = useId();
  const shown = all ? rows : rows.slice(0, first);
  const more = <RowsToggle total={rows.length} first={first} all={all} onChange={setAll} />;
  const jump = (
    <Button
      size="sm"
      className={s.mapJump}
      aria-controls={mapId}
      onPress={() => {
        const map = document.getElementById(mapId);
        map?.focus({ preventScroll: true });
        map?.scrollIntoView({ block: "start" });
      }}
    >
      <MapIcon size={16} aria-hidden /> К картограмме
    </Button>
  );
  return { shown, more, mapId, jump };
}
