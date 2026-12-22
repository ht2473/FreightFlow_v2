import { Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "./index";
import { toast } from "./toast";

/** Копирует уже показанное значение. При отказе браузера оно остаётся доступным в исходном блоке. */
export function CopyValue({
  value,
  label = "Скопировать",
  compact = false,
}: {
  value: string;
  label?: string;
  compact?: boolean;
}) {
  const [manual, setManual] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setManual(false);
      toast.success("Скопировано");
    } catch {
      setManual(true);
    }
  };
  return (
    <>
      <Button size="sm" variant="ghost" aria-label={label} onPress={() => void copy()}>
        <Copy size={15} aria-hidden />
        {!compact && "Скопировать"}
      </Button>
      {manual && <small role="status">Браузер запретил копирование. Выделите текст вручную.</small>}
    </>
  );
}
