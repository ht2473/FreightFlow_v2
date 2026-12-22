import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  Map as MapIcon,
  SlidersHorizontal,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { useCompact } from "../useCompact";
import s from "./MapPanel.module.css";

/** На телефоне панель раскрывается над картой. Карта не меняет размер и положение при переключении. */
export function MapPanel({
  label,
  className,
  children,
  layers = false,
  defaultMobileOpen = !layers,
  mobileOpen,
  onMobileChange,
}: {
  label: string;
  className: string | undefined;
  children: ReactNode;
  layers?: boolean;
  defaultMobileOpen?: boolean;
  mobileOpen?: boolean;
  onMobileChange?: (value: boolean) => void;
}) {
  const compact = useCompact();
  const mobile = useState(defaultMobileOpen);
  const desktop = useState(true);
  const [open, setOpen] = compact
    ? mobileOpen !== undefined && onMobileChange
      ? ([mobileOpen, onMobileChange] as const)
      : mobile
    : desktop;
  const action = `${open ? "Свернуть" : "Развернуть"} панель «${label}»`;
  const id = useId();
  const Icon = open ? MapIcon : layers ? Layers : SlidersHorizontal;
  const Chevron = compact ? (open ? ChevronDown : ChevronUp) : open ? ChevronLeft : ChevronRight;
  return (
    <div className={s.wrap} data-expanded={open}>
      <button
        type="button"
        className={s.toggle}
        aria-label={compact ? undefined : action}
        title={compact ? undefined : action}
        aria-controls={id}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {compact && <Icon size={18} aria-hidden />}
        {compact && <span>{open ? "К карте" : layers ? "Объекты и слои" : label}</span>}
        <Chevron size={18} aria-hidden />
      </button>
      <aside className={className} id={id} aria-label={label}>
        {children}
      </aside>
    </div>
  );
}
