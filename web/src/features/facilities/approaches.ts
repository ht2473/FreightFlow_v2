import type { Schemas } from "@/shared/api/client";

type Point = { lon: number; lat: number };
export type Gate = Point & {
  id: string;
  name: string;
  time: string;
  evidence: string;
  instructions: string;
  revoked: string | null;
};
export type Rule = { kind: string; value?: number; condition?: string; directional: boolean };
export type Road = Point & {
  id: string;
  name: string | null;
  distance: number;
  class: string;
  oneway: boolean;
  access: string | null;
  closures: number;
  rules: Rule[];
  seen: string;
};
export type Approaches = { gates: Gate[]; roads: Road[] };

export function parseGate(text: string) {
  const m = /^\s*(\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(\d{1,3}(?:\.\d+)?)\s*$/u.exec(text);
  if (!m) return;
  const [, y, x] = m;
  const lat = Number(y),
    lon = Number(x);
  if (lat >= 54.9 && lat <= 56.55 && lon >= 36.3 && lon <= 39) return { lat, lon };
}

export function exceeds(rule: Rule, p: Schemas["VehicleProfile"] | undefined) {
  if (!p || rule.value === undefined || rule.value <= 0) return false;
  const measures: Record<string, number> = {
    maxweight: p.grossT,
    maxaxleload: p.axleLoadT,
    maxheight: p.heightM,
    maxwidth: p.widthM,
    maxlength: p.lengthM,
  };
  const measure = measures[rule.kind];
  return measure !== undefined && measure > rule.value;
}

export const roadClass: Record<string, string> = {
  service: "Служебный проезд",
  residential: "Жилая улица",
  living_street: "Жилая зона",
  unclassified: "Местная дорога",
  primary: "Основная дорога",
  secondary: "Районная дорога",
  tertiary: "Местная улица",
};
export const accessType: Record<string, string> = {
  private: "Частная территория",
  no: "Доступ закрыт",
  destination: "Только к месту назначения",
  customers: "Только для клиентов",
  delivery: "Только для доставки",
};
