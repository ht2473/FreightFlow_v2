import { CalendarDays, ChevronDown, ChevronUp } from "lucide-react";
import { Slider, SliderThumb, SliderTrack } from "react-aria-components";
import { useMapOverlay } from "@/shared/map/useMapOverlay";
import { Button } from "@/shared/ui";
import s from "./map.module.css";
import { m } from "./messages";

/** Диапазон шкалы: два года назад и полгода вперёд от сегодняшнего дня. */
const back = 730;
const ahead = 183;

/** Шкала времени слоя работ: день от сегодняшнего (0 — сегодня). */
export function WorkDate({ day, offset, onChange }: { day: string; offset: number; onChange: (days: number) => void }) {
  const [open, toggle] = useMapOverlay();
  const folded = !open;
  return (
    <div className={`${s.float} ${s.workDate}`} data-folded={folded}>
      <button
        type="button"
        className={s.dateToggle}
        aria-expanded={!folded}
        aria-label={folded ? `Развернуть шкалу работ, ${day}` : "Свернуть шкалу работ"}
        onClick={toggle}
      >
        {folded ? (
          <>
            <CalendarDays size={16} />
            {day}
            <ChevronDown size={16} />
          </>
        ) : (
          <ChevronUp size={18} />
        )}
      </button>
      {!folded && (
        <>
          <Slider
            className={s.workDateSlider}
            aria-label={m.workDate}
            minValue={-back}
            maxValue={ahead}
            step={1}
            value={offset}
            onChange={(v) => onChange(Array.isArray(v) ? (v[0] ?? 0) : v)}
            formatOptions={{ style: "unit", unit: "day", signDisplay: "exceptZero" }}
          >
            <div className={s.workDateHead}>
              <span className={s.workDateLabel}>{m.workDate}</span>
              <b className="num">{day}</b>
            </div>
            <SliderTrack className={s.opacityTrack}>
              <SliderThumb className={s.opacityThumb} />
            </SliderTrack>
          </Slider>
          <Button size="sm" variant="ghost" isDisabled={offset === 0} onPress={() => onChange(0)}>
            {m.today}
          </Button>
        </>
      )}
    </div>
  );
}
