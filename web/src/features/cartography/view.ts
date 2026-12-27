import { defaultParseSearch, defaultStringifySearch } from "@tanstack/react-router";
import { z } from "zod";
import type { Zone } from "./layers";

export const styles = {
  points: "Реестр",
  heat: "Плотность объектов",
  buildings: "Здания в 3D",
  area: "Застройка",
  confidence: "Достоверность",
};
export type AtlasMode = keyof typeof styles;
export type Camera = { center: [number, number]; zoom: number; bearing: number; pitch: number };

function pair(text: string): [number, number] | undefined {
  const values = text.split(",");
  if (values.length !== 2) return;
  const [lon, lat] = values.map(Number);
  if (lon !== undefined && lat !== undefined && lon >= 36.3 && lon <= 39 && lat >= 54.9 && lat <= 56.55)
    return [lon, lat];
}

export function readZone(value?: string): Zone | undefined {
  if (!value) return;
  const [a, b, ...rest] = value.split(":");
  const sw = pair(a ?? "");
  const ne = pair(b ?? "");
  if (!rest.length && sw && ne && sw[0] < ne[0] && sw[1] < ne[1]) return [sw, ne];
}

const mode = z.enum(Object.keys(styles) as AtlasMode[]);
const snapshot = z.iso.date();
const shared = z.strictObject({
  c: z
    .string()
    .max(64)
    .refine((value) => !!pair(value)),
  z: z.number().min(8).max(18),
  bearing: z.number().min(-180).max(180),
  pitch: z.number().min(0).max(60),
  mode,
  day: snapshot,
  compare: mode.optional(),
  other: snapshot.optional(),
  zone: z
    .string()
    .max(128)
    .refine((value) => !!readZone(value))
    .optional(),
});
export const atlasSearchSchema = shared.partial().strip().catch({});
export type AtlasSearch = z.infer<typeof atlasSearchSchema>;

export function cameraOf(view: AtlasSearch): Camera | undefined {
  const center = pair(view.c ?? "");
  return center && view.z !== undefined
    ? { center, zoom: view.z, pitch: view.pitch ?? 0, bearing: view.bearing ?? 0 }
    : undefined;
}

export function atlasLink(
  camera: Camera,
  mode: AtlasMode,
  day: string,
  comparison?: { mode: AtlasMode; day: string },
  zone?: Zone,
) {
  return (
    "/cartography" +
    defaultStringifySearch({
      c: camera.center.join(","),
      z: camera.zoom,
      bearing: camera.bearing,
      pitch: camera.pitch,
      mode,
      day,
      compare: comparison?.mode,
      other: comparison?.day,
      zone: zone?.map((corner) => corner.join(",")).join(":"),
    })
  );
}

export function sharedAtlas(url: URL) {
  if (url.pathname !== "/cartography" || url.searchParams.size !== new Set(url.searchParams.keys()).size) return;
  const result = shared.safeParse(defaultParseSearch(url.search));
  if (result.success && Boolean(result.data.compare) === Boolean(result.data.other)) return result.data;
}
