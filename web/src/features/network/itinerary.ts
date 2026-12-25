import { z } from "zod";
import {
  asVehicle,
  emptyWindow,
  parseWindows,
  passKeys,
  type VehicleFields,
  vehicleFields,
  type WindowFields,
  windowFields,
} from "./journey";

const share = z.object({
  points: z
    .tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)])
    .array()
    .min(2)
    .max(25),
  fields: vehicleFields,
  passes: passKeys,
  departure: z.string().datetime(),
  windows: windowFields.array().max(25),
});
export type Itinerary = {
  points: [number, number][];
  fields: VehicleFields;
  passes: string[];
  departure: string;
  windows: WindowFields[];
};

/** В ссылке только параметры расчёта. Названия клиентов и тарифы остаются в браузере. */
export function tripLink({ points, fields, passes, departure, windows }: Itinerary) {
  const data = JSON.stringify({ points, fields, passes, departure, windows });
  const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(data)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  return encoded.length <= 8000 ? `/network?trip=${encoded}` : "";
}

export function readTrip(input: string | undefined) {
  if (!input || input.length > 8000) return null;
  try {
    const data = atob(input.replaceAll("-", "+").replaceAll("_", "/"));
    const value = share.parse(JSON.parse(new TextDecoder().decode(Uint8Array.from(data, (c) => c.charCodeAt(0)))));
    if (
      value.windows.length !== value.points.length ||
      !asVehicle(value.fields) ||
      !parseWindows(value.windows, value.departure)
    )
      return null;
    value.windows[0] = emptyWindow;
    return value;
  } catch {
    return null;
  }
}
