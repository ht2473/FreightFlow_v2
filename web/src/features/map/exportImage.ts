import type { Map as MapLibreMap } from "maplibre-gl";
import { color, type MapLayer, type Palette } from "@/shared/map/dataLayers";

/** Строка легенды на изображении: заголовок слоя, элемент со значком или пояснение. */
export type LegendRow =
  | { kind: "title"; text: string }
  | { kind: "item"; text: string; geometry: MapLayer["geometry"]; color: string }
  | { kind: "note"; text: string };

/** Строки легенды включённых слоёв — те же, что в легенде страницы. */
export function legendRows(layers: MapLayer[]): LegendRow[] {
  const rows: LegendRow[] = [];
  for (const l of layers) {
    if (l.style.kind === "category" && l.style.categories.length > 0) {
      rows.push({ kind: "title", text: l.title });
      for (const c of l.style.categories) {
        rows.push({ kind: "item", text: c.label, geometry: l.geometry, color: c.color });
      }
    } else {
      rows.push({ kind: "item", text: l.title, geometry: l.geometry, color: l.style.color ?? "acc" });
    }
    if (l.style.note) {
      rows.push({ kind: "note", text: l.style.note });
    }
  }
  return rows;
}

/** Источники данных изображения: подложка и атрибуция каждого включённого слоя, без повторов. */
export function attributionText(layers: MapLayer[], basemap: boolean): string {
  const parts = new Set<string>();
  if (basemap) {
    parts.add("Protomaps");
  }
  parts.add("© участники OpenStreetMap");
  for (const l of layers) {
    for (const p of l.attribution.split(";")) {
      if (p.trim()) {
        parts.add(p.trim());
      }
    }
  }
  parts.add("MapLibre");
  return [...parts].join(" · ");
}

/** WebGL читается в кадре render, когда завершены перемещения и загрузка тайлов. */
function captureCanvas(map: MapLibreMap): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(cancel, 15000);
    function cleanup() {
      window.clearTimeout(timer);
      map.off("render", capture);
      map.off("remove", cancel);
    }
    function cancel() {
      cleanup();
      reject(new Error("map-not-ready"));
    }
    function capture() {
      if (map.isMoving() || !map.loaded() || !map.areTilesLoaded()) return;
      cleanup();
      try {
        const src = map.getCanvas();
        if (!src.width || !src.height || !src.clientWidth) throw new Error("empty");
        const copy = document.createElement("canvas");
        const scale = Math.min(1, Math.sqrt(10000000 / (src.width * src.height)));
        copy.width = Math.round(src.width * scale);
        copy.height = Math.round(src.height * scale);
        const ctx = copy.getContext("2d");
        if (!ctx) throw new Error("canvas");
        ctx.drawImage(src, 0, 0, copy.width, copy.height);
        resolve(copy);
      } catch (err) {
        reject(err);
      }
    }
    map.on("render", capture);
    map.on("remove", cancel);
    map.triggerRepaint();
  });
}

/** Переносит длинные слова и адреса, сохраняя все символы. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const char of word) {
      if (line && ctx.measureText(line + char).width > width) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Карта целиком, затем подпись, легенда по слоям и источники. Все размеры до отрисовки — в CSS-пикселях. */
export async function mapImage(
  map: MapLibreMap,
  opts: {
    title: string;
    layers: MapLayer[];
    palette: Palette;
    basemap: boolean;
    workDate?: string;
    scale?: { color: string; text: string }[];
    publication?: boolean;
  },
): Promise<Blob> {
  const frame = await captureCanvas(map);
  const width = map.getCanvas().clientWidth;
  const height = (frame.height * width) / frame.width;
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  const p = opts.palette;
  const out = document.createElement("canvas");
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const pad = 16;
  const inner = width - 2 * pad;
  const draw: (() => void)[] = [];
  const block = (text: string, x: number, y: number, w: number, size: number, bold = false, muted = false) => {
    const font = `${bold ? "600 " : ""}${size}px ${family}`;
    ctx.font = font;
    const lines = wrap(ctx, text, w);
    const step = size + 6;
    draw.push(() => {
      ctx.font = font;
      ctx.fillStyle = color(p, muted ? "tx2" : "tx");
      lines.forEach((value, i) => {
        ctx.fillText(value, x, y + step * (i + 0.5));
      });
    });
    return y + lines.length * step;
  };
  let y = block(opts.title, pad, height + pad, inner, width < 350 ? 13 : 15, true);
  if (opts.publication) {
    const center = map.getCenter();
    const middle = map.project(center);
    const north = map.project([center.lng, center.lat + 0.001]);
    const angle = Math.atan2(north.x - middle.x, middle.y - north.y);
    const metres = center.distanceTo(map.unproject([middle.x + 1, middle.y]));
    const bar = scaleBar(metres, Math.min(inner - 58, 144));
    const top = y;
    draw.push(() => {
      ctx.save();
      ctx.font = `600 12px ${family}`;
      ctx.fillStyle = ctx.strokeStyle = color(p, "tx");
      ctx.textAlign = "center";
      ctx.fillText("С", pad + 16, top + 11);
      ctx.translate(pad + 16, top + 33);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(7, 11);
      ctx.lineTo(0, 7);
      ctx.lineTo(-7, 11);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      if (bar) {
        const x = pad + 46;
        ctx.save();
        ctx.strokeStyle = ctx.fillStyle = color(p, "tx");
        ctx.font = `12px ${family}`;
        ctx.fillText(bar.text, x, top + 18);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, top + 27);
        ctx.lineTo(x, top + 34);
        ctx.lineTo(x + bar.width, top + 34);
        ctx.lineTo(x + bar.width, top + 27);
        ctx.stroke();
        ctx.restore();
      }
    });
    y =
      block(
        `Центр · ${center.lat.toFixed(5)}° с. ш., ${center.lng.toFixed(5)}° в. д. · Масштаб по горизонтали в центре карты · Наклон ${Math.round(map.getPitch())}°`,
        pad,
        top + 52,
        inner,
        12,
        false,
        true,
      ) + 6;
  }
  if (opts.workDate) y = block(`Дорожные работы на ${opts.workDate}`, pad, y + 3, inner, 12, false, true);
  for (const item of opts.scale ?? []) {
    const cy = y + 9.5;
    draw.push(() => swatch(ctx, "point", item.color, pad, cy, 1));
    y = block(item.text, pad + 23, y, inner - 23, 13) + 3;
  }
  if (opts.layers.length) {
    y = block("Легенда", pad, y + 14, inner, 13, true) + 8;
    const count = Math.max(1, Math.min(3, opts.layers.length, Math.floor((inner + 24) / 320)));
    const colWidth = (inner - 24 * (count - 1)) / count;
    const bottoms = Array.from({ length: count }, () => y);
    for (const layer of opts.layers) {
      const col = bottoms.indexOf(Math.min(...bottoms));
      const x = pad + col * (colWidth + 24);
      let pos = bottoms[col] ?? y;
      for (const row of legendRows([layer])) {
        if (row.kind === "item") {
          const cy = pos + 9.5;
          draw.push(() => swatch(ctx, row.geometry, color(p, row.color), x, cy, 1));
          pos = block(row.text, x + 23, pos, colWidth - 23, 13) + 3;
        } else if (row.kind === "note") {
          pos = block(row.text, x, pos, colWidth, 12, false, true);
        } else pos = block(row.text, x, pos, colWidth, 13, true) + 4;
      }
      bottoms[col] = pos + 11;
    }
    y = Math.max(...bottoms);
  } else y += 12;
  const ruleY = y;
  y = block(attributionText(opts.layers, opts.basemap), pad, y + 12, inner, 11, false, true) + pad;
  // Ограничиваем расход памяти на экранах с высокой плотностью пикселей и длинных легендах.
  const scale = Math.min(frame.width / width, 8192 / Math.max(width, y), Math.sqrt(14000000 / (width * y)));
  out.width = Math.round(width * scale);
  out.height = Math.ceil(y * scale);
  ctx.fillStyle = color(p, "panel");
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(frame, 0, 0, out.width, Math.round(height * scale));
  frame.width = 0;
  ctx.scale(scale, scale);
  ctx.textBaseline = "middle";
  ctx.fillStyle = color(p, "n8");
  ctx.fillRect(pad, ruleY, inner, 1);
  for (const paint of draw) paint();
  return new Promise((resolve, reject) =>
    out.toBlob((b) => {
      out.width = 0;
      if (b) resolve(b);
      else reject(new Error("png"));
    }, "image/png"),
  );
}

export function scaleBar(metresPerPixel: number, width: number) {
  const distance = metresPerPixel * width;
  if (!Number.isFinite(distance) || distance <= 0) return null;
  const base = 10 ** Math.floor(Math.log10(distance));
  const length = base * (distance / base >= 5 ? 5 : distance / base >= 2 ? 2 : 1);
  return { width: length / metresPerPixel, text: length >= 1000 ? `${length / 1000} км` : `${length} м` };
}

function swatch(
  ctx: CanvasRenderingContext2D,
  geometry: MapLayer["geometry"],
  c: string,
  x: number,
  cy: number,
  k: number,
) {
  ctx.fillStyle = c;
  ctx.strokeStyle = c;
  if (geometry === "point") {
    ctx.beginPath();
    ctx.arc(x + 6 * k, cy, 5 * k, 0, Math.PI * 2);
    ctx.fill();
  } else if (geometry === "line") {
    ctx.fillRect(x, cy - 1.5 * k, 14 * k, 3 * k);
  } else {
    ctx.lineWidth = 1.5 * k;
    ctx.strokeRect(x, cy - 5 * k, 14 * k, 10 * k);
  }
}
