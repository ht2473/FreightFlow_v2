import { ChevronDown, ChevronUp } from "lucide-react";
import { num } from "@/shared/format";
import { Button } from "./index";
import s from "./ui.module.css";

export function RowsToggle({
  total,
  first,
  all,
  onChange,
}: {
  total: number;
  first: number;
  all: boolean;
  onChange: (all: boolean) => void;
}) {
  if (total <= first) return null;
  const Icon = all ? ChevronUp : ChevronDown;
  return (
    <div className={s.rowsToggle}>
      <span className="num" role="status">
        {num(all ? total : first)} из {num(total)}
      </span>
      <Button size="sm" aria-expanded={all} onPress={() => onChange(!all)}>
        {all ? `Первые ${num(first)}` : `Показать все ${num(total)}`}
        <Icon size={15} aria-hidden />
      </Button>
    </div>
  );
}
