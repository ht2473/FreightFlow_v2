import { parseRate } from "./journey";

export type Quote = { revenue: string; extra: string; commission: string; margin: string };

export const emptyQuote: Quote = { revenue: "", extra: "", commission: "", margin: "" };

export function parseAmount(text: string) {
  return /[.,]\d{3,}/.test(text) ? null : parseRate(text);
}

export function parseQuote(q: Quote) {
  const revenue = parseAmount(q.revenue);
  const extra = parseAmount(q.extra);
  const commission = parseAmount(q.commission);
  const margin = parseAmount(q.margin);
  if (!q.revenue.trim() || revenue === null || extra === null || commission === null || margin === null) return null;
  if (commission + margin >= 100) return null;
  return { revenue, extra, commission, margin };
}

export function profit(
  estimate: number,
  km: number,
  seconds: number,
  quote: NonNullable<ReturnType<typeof parseQuote>>,
) {
  // Деньги считаем в копейках. Цену для заданной маржи округляем вверх.
  const revenue = Math.round(quote.revenue * 100);
  const cost = Math.round(estimate * 100) + Math.round(quote.extra * 100);
  const fee = Math.round(quote.commission * 100);
  const commission = Math.round((revenue * fee) / 10000);
  const spent = cost + commission;
  const earned = revenue - spent;
  const price = (margin: number) => Math.ceil((cost * 10000) / (10000 - fee - Math.round(margin * 100)));
  const minimum = price(0);
  const target = price(quote.margin);
  if (![revenue, spent, earned, minimum, target].every(Number.isSafeInteger)) return null;
  return {
    commission: commission / 100,
    spent: spent / 100,
    earned: earned / 100,
    margin: revenue ? (earned * 100) / revenue : null,
    returnOnCost: spent ? (earned * 100) / spent : null,
    perKm: km > 0 ? earned / 100 / km : null,
    perHour: seconds > 0 ? (earned / 100) * (3600 / seconds) : null,
    minimum: minimum / 100,
    target: target / 100,
    difference: (revenue - target) / 100,
  };
}
