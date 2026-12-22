/** Границы классов по квантилям: не больше n классов, без повторов. */
export function breaks(values: number[], n = 5): number[] {
  const s = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  if (s.length === 0 || n < 2) {
    return [];
  }
  const out: number[] = [];
  for (let i = 1; i < n; i++) {
    const v = s[Math.min(s.length - 1, Math.floor((i * s.length) / n))] ?? 0;
    if (v > (out.at(-1) ?? s[0] ?? -Infinity)) {
      out.push(v);
    }
  }
  // Если минимум заполнил все квантили, отделяем остальные значения от него.
  if (!out.length) {
    const next = s.find((v) => v !== s[0]);
    if (next !== undefined) out.push(next);
  }
  return out;
}
