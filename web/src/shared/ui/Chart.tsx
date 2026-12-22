import { BarChart, LineChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { FileSpreadsheet, ImageDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { num } from "@/shared/format";
import { useResolvedTheme } from "@/shared/useResolvedTheme";
import s from "./Chart.module.css";
import { Button } from "./index";

echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, CanvasRenderer]);

/** Ряд графика: цвет — роль токена (acc, cat1…cat8), у нескольких рядов — ещё и форма маркера. */
export interface ChartSeries {
  name: string;
  caption?: string;
  kind: "line" | "bar";
  color: string;
  data: (number | null)[];
  stack?: string;
  /** Пунктир — модельные значения (прогноз). */
  dashed?: boolean;
}

/** Полоса интервала (например, прогноза): нижняя и верхняя граница по подписям оси. */
export interface ChartBand {
  name: string;
  lo: (number | null)[];
  hi: (number | null)[];
}

const markers = ["circle", "rect", "triangle", "diamond", "roundRect", "pin", "arrow", "emptyCircle"];

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
}

type KeyItem = { name: string; caption: string; color: string; kind: "line" | "bar" | "band" | "dashed" };

function chartKeys(series: ChartSeries[], band?: ChartBand): KeyItem[] {
  const keys = series.map<KeyItem>((row) => ({
    name: row.name,
    caption: row.caption ?? row.name,
    color: row.color,
    kind: row.dashed ? "dashed" : row.kind,
  }));
  if (band) keys.push({ name: band.name, caption: band.name, color: "acc", kind: "band" });
  return keys;
}

// В PNG добавляем заголовок и только видимые ряды. Высоту определяем после переноса строк.
function savePng(chart: echarts.ECharts, name: string, title: string, keys: KeyItem[]) {
  chart.dispatchAction({ type: "hideTip" });
  const image = chart.renderToCanvas({ pixelRatio: 2, backgroundColor: token("panel") });
  const out = document.createElement("canvas");
  const ctx = out.getContext("2d");
  if (!ctx) return;
  const font = `24px ${getComputedStyle(chart.getDom()).fontFamily}`;
  ctx.font = font;
  const rows: { text: string; key?: KeyItem }[] = [];
  const append = (text: string, key?: KeyItem) => {
    let line = "";
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > image.width - 108) {
        rows.push({ text: line, key });
        line = word;
      } else line = next;
    }
    rows.push({ text: line, key });
  };
  append(title);
  if (keys.length > 1 || keys[0]?.caption !== title) for (const key of keys) append(key.caption, key);
  const top = rows.length * 38 + 24;
  out.width = image.width;
  out.height = image.height + top;
  ctx.fillStyle = token("panel");
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.font = font;
  ctx.textBaseline = "middle";
  rows.forEach(({ text, key }, index) => {
    const y = 30 + 38 * index;
    if (key) {
      ctx.fillStyle = token(key.color);
      if (key.kind === "band") ctx.globalAlpha = 0.3;
      if (key.kind === "dashed") {
        ctx.fillRect(20, y - 2, 16, 4);
        ctx.fillRect(44, y - 2, 16, 4);
      } else if (key.kind === "line") ctx.fillRect(20, y - 2, 40, 4);
      else ctx.fillRect(20, y - 9, 40, 18);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = token("tx");
    ctx.fillText(text, key ? 72 : 20, y, out.width - (key ? 92 : 40));
  });
  ctx.drawImage(image, 0, top);
  download(`${name}.png`, out.toDataURL("image/png"));
}

/** Сохранение файла из браузера. */
function download(name: string, href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
}

/** Данные графика в CSV (UTF-8 с BOM — Excel распознаёт кодировку; разделитель — точка с запятой). */
export function chartCsv(labels: string[], series: ChartSeries[], band?: ChartBand): string {
  const cols = [...series.map((x) => x.name), ...(band ? [`${band.name}: от`, `${band.name}: до`] : [])];
  const cell = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));
  const quote = (v: string) => (/[;"\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
  const rows = labels.map((l, i) =>
    [quote(l), ...series.map((x) => cell(x.data[i])), ...(band ? [cell(band.lo[i]), cell(band.hi[i])] : [])].join(";"),
  );
  return `﻿${[["Период", ...cols].map(quote).join(";"), ...rows].join("\r\n")}\r\n`;
}

/**
 * График по месяцам или категориям (DESIGN.md, раздел 8): сетка — line, подписи — tx2,
 * несколько рядов — палитра cat и форма маркера; прогноз — пунктир и полоса интервала.
 * Подпись для чтения с экрана — label; exportName — кнопки выгрузки PNG и CSV.
 */
export function Chart({
  labels,
  series,
  band,
  label,
  unit,
  height = 260,
  exportName,
  compact,
}: {
  labels: string[];
  series: ChartSeries[];
  band?: ChartBand;
  label: string;
  unit?: string;
  height?: number;
  exportName?: string;
  /** Короткие подписи в узкой карточке. */
  compact?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const theme = useResolvedTheme();
  const [hidden, setHidden] = useState<string[]>([]);
  const keys = chartKeys(series, band);
  const active = keys.filter((key) => !hidden.includes(key.name));

  // Цвета берутся из токенов текущей темы: при смене темы график строится заново.
  // biome-ignore lint/correctness/useExhaustiveDependencies: theme меняет значения токенов
  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const chart = echarts.init(el, undefined, { renderer: "canvas" });
    chartRef.current = chart;
    const text = token("tx2");
    const line = token("line");
    const visible = series.filter((row) => !hidden.includes(row.name));
    const interval = band && !hidden.includes(band.name) ? band : undefined;
    const fmt = (v: number) => num(v, Math.abs(v) >= 100 ? 0 : 3) + (unit ? ` ${unit}` : "");
    const tooltip = (params: { dataIndex: number }[]) => {
      const idx = params[0]?.dataIndex;
      if (idx === undefined) return "";
      const box = document.createElement("div");
      const head = document.createElement("strong");
      head.textContent = labels[idx] ?? "";
      box.append(head);
      const add = (name: string, value: string) => {
        const row = document.createElement("div");
        row.textContent = `${name} — ${value}`;
        box.append(row);
      };
      for (const row of visible) {
        const v = row.data[idx];
        if (v == null || (row.dashed && band && band.lo[idx] == null)) continue;
        add(row.caption ?? row.name, fmt(v));
      }
      const lo = interval?.lo[idx],
        hi = interval?.hi[idx];
      if (interval && lo != null && hi != null)
        add(interval.name, `${num(lo, Math.abs(lo) >= 100 ? 0 : 3)} – ${fmt(hi)}`);
      return box.childElementCount > 1 ? box : "";
    };
    // Два ряда в стопке образуют полосу интервала. Скрываем обе части вместе.
    const bandSeries = interval
      ? [
          {
            name: `${interval.name}: от`,
            type: "line",
            data: interval.lo,
            stack: "band",
            stackStrategy: "all",
            symbol: "none",
            lineStyle: { opacity: 0 },
            emphasis: { disabled: true },
          },
          {
            name: interval.name,
            type: "line",
            data: interval.hi.map((h, i) => (h == null || interval.lo[i] == null ? null : h - (interval.lo[i] ?? 0))),
            stack: "band",
            stackStrategy: "all",
            symbol: "none",
            lineStyle: { opacity: 0 },
            areaStyle: { color: token("acc"), opacity: 0.15 },
            emphasis: { disabled: true },
          },
        ]
      : [];
    chart.setOption({
      animation: false,
      textStyle: { fontFamily: getComputedStyle(el).fontFamily, color: text },
      grid: { left: 6, right: 12, top: 16, bottom: 10, containLabel: true },
      tooltip: {
        trigger: "axis",
        confine: true,
        transitionDuration: 0,
        formatter: tooltip,
        extraCssText:
          "max-width:min(248px, 85%); white-space:normal; overflow-wrap:anywhere; line-height:1.55; pointer-events:none;",
        backgroundColor: token("panel"),
        borderColor: line,
        textStyle: { color: token("tx"), fontSize: 12 },
      },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: line } },
        axisTick: { show: false },
        axisLabel: { color: text, fontSize: 11, hideOverlap: true, margin: 10 },
      },
      yAxis: {
        type: "value",
        splitNumber: height < 250 ? 4 : 5,
        splitLine: { lineStyle: { color: line } },
        axisLabel: { color: text, fontSize: 11, hideOverlap: true, formatter: (v: number) => num(v, 6) },
      },
      series: [
        ...bandSeries,
        ...visible.map((x) => ({
          name: x.name,
          type: x.kind,
          data: x.data,
          stack: x.stack,
          symbol: series.length > 1 ? markers[series.indexOf(x) % markers.length] : "circle",
          symbolSize: 6,
          showSymbol: x.data.length <= 40,
          itemStyle: { color: token(x.color) },
          lineStyle: { width: 2, type: x.dashed ? "dashed" : "solid" },
          barMaxWidth: 18,
        })),
      ],
    });
    const ro = new ResizeObserver(() => {
      if (el.clientWidth && (chart.getWidth() !== el.clientWidth || chart.getHeight() !== el.clientHeight))
        chart.resize();
    });
    ro.observe(el);
    const hide = () => chart.dispatchAction({ type: "hideTip" });
    const dismiss = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) hide();
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", handleEscape);
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [labels, series, band, unit, theme, hidden, height]);
  return (
    <div className={s.wrap}>
      {keys.length > 1 && (
        <fieldset className={s.legend} aria-label="Ряды графика">
          {keys.map((key) => {
            const on = !hidden.includes(key.name);
            const last = on && active.length === 1;
            return (
              <button
                type="button"
                key={key.name}
                aria-pressed={on}
                aria-disabled={last}
                title={last ? "Оставьте хотя бы один ряд" : key.name}
                onClick={() => {
                  if (!last) setHidden(on ? [...hidden, key.name] : hidden.filter((n) => n !== key.name));
                }}
              >
                <span aria-hidden className={s[key.kind]} style={{ color: `var(--${key.color})` }} />
                {compact && key.kind === "band" ? "80 %" : key.caption}
              </button>
            );
          })}
        </fieldset>
      )}
      <div ref={ref} role="img" aria-label={label} style={{ width: "100%", height }} />
      {exportName && (
        <div className={s.tools}>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Скачать изображение графика · PNG"
            onPress={() => {
              if (chartRef.current) savePng(chartRef.current, exportName, label, active);
            }}
          >
            <ImageDown size={15} aria-hidden /> PNG
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Скачать данные графика · CSV"
            onPress={() => {
              const blob = new Blob([chartCsv(labels, series, band)], { type: "text/csv;charset=utf-8" });
              const url = URL.createObjectURL(blob);
              download(`${exportName}.csv`, url);
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            <FileSpreadsheet size={15} aria-hidden /> CSV
          </Button>
        </div>
      )}
    </div>
  );
}
