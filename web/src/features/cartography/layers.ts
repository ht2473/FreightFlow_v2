import type { Feature, FeatureCollection, Geometry, Position } from "geojson";
import { z } from "zod";

const pair = z
  .array(z.number().finite())
  .min(2)
  .max(3)
  .refine((a) => Math.abs(a[0] ?? 181) <= 180 && Math.abs(a[1] ?? 91) <= 90);
const line = z.array(pair).min(2);
const ring = line.min(4).refine((a) => a[0]?.[0] === a.at(-1)?.[0] && a[0]?.[1] === a.at(-1)?.[1]);
const polygon = z.array(ring).min(1);
const geometry = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Point"), coordinates: pair }),
  z.object({ type: z.literal("LineString"), coordinates: line }),
  z.object({ type: z.literal("Polygon"), coordinates: polygon }),
  z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(polygon).min(1) }),
  z.object({ type: z.literal("MultiLineString"), coordinates: z.array(line).min(1) }),
  z.object({ type: z.literal("MultiPoint"), coordinates: z.array(pair).min(1) }),
]);
function csvRow(s: string, sep: string) {
  const row: string[] = [];
  let value = "",
    quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') {
      if (quoted && s[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === sep && !quoted) {
      row.push(value.trim());
      value = "";
    } else value += c;
  }
  if (quoted) throw Error("Незакрытые кавычки");
  return [...row, value.trim()];
}
function csv(text: string) {
  const [head = "", ...rows] = text.trim().split(/\r?\n/);
  const sep = head.includes(";") ? ";" : ",";
  const fields = csvRow(head.toLowerCase(), sep);
  const number = (s: string | undefined) => (s ? Number(s.replace(",", ".")) : NaN);
  return rows
    .filter((s) => s.trim())
    .map((s) => {
      const row = csvRow(s, sep);
      return {
        properties: { name: row[fields.indexOf("name")] },
        geometry: {
          type: "Point",
          coordinates: [number(row[fields.indexOf("lon")]), number(row[fields.indexOf("lat")])],
        },
      };
    });
}
function kml(text: string) {
  if (/<!DOCTYPE/i.test(text)) throw Error("Формат KML");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw Error("Формат KML");
  return Array.from(doc.querySelectorAll("Placemark")).flatMap((p) =>
    Array.from(p.querySelectorAll("Point,LineString,Polygon")).map((g) => {
      const rings = Array.from(g.querySelectorAll("coordinates")).map(
        (c) =>
          c.textContent
            ?.trim()
            .split(/\s+/)
            .map((v) =>
              v
                .split(",")
                .slice(0, 2)
                .map((n) => (n ? Number(n) : NaN)),
            ) ?? [],
      );
      return {
        properties: { name: p.querySelector("name")?.textContent },
        geometry: {
          type: g.localName,
          coordinates: g.localName === "Point" ? rings[0]?.[0] : g.localName === "Polygon" ? rings : rings[0],
        },
      };
    }),
  );
}
export function readLayer(name: string, text: string): FeatureCollection {
  const input = /\.csv$/i.test(name) ? csv(text) : /\.kml$/i.test(name) ? kml(text) : JSON.parse(text).features;
  if (!Array.isArray(input) || !input.length || input.length > 10000) throw Error("Количество объектов");
  const features: Feature[] = input.map((f) => ({
    type: "Feature",
    geometry: geometry.parse(f.geometry),
    properties: { name: String(f.properties?.name ?? "").slice(0, 150) },
  }));
  return { type: "FeatureCollection", features };
}
export function bounds(data: FeatureCollection): [[number, number], [number, number]] {
  let minX = 180,
    minY = 90,
    maxX = -180,
    maxY = -90;
  const visit = (p: Position | Position[] | Position[][] | Position[][][]) => {
    if (typeof p[0] === "number" && typeof p[1] === "number") {
      minX = Math.min(minX, p[0]);
      minY = Math.min(minY, p[1]);
      maxX = Math.max(maxX, p[0]);
      maxY = Math.max(maxY, p[1]);
    } else for (const child of p) if (typeof child !== "number") visit(child);
  };
  for (const f of data.features) if (f.geometry.type !== "GeometryCollection") visit(f.geometry.coordinates);
  return [
    [minX, minY],
    [maxX, maxY],
  ];
}
export type Zone = [[number, number], [number, number]];
export function zoneGeometry([[x, y], [a, b]]: Zone): Geometry {
  return {
    type: "Polygon",
    coordinates: [
      [
        [x, y],
        [a, y],
        [a, b],
        [x, b],
        [x, y],
      ],
    ],
  };
}
