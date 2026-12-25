/** Подсказка при повторном использовании расчёта. 30 дней — порог напоминания. */
export function graphWarning(iso: string | null | undefined, now = Date.now()) {
  const built = Date.parse(iso ?? "");
  if (!Number.isFinite(built) || built > now)
    return "Не удалось подтвердить дату дорожного графа. Сверьте проезд и ограничения перед рейсом.";
  return now - built > 30 * 86400000
    ? "Дорожный граф старше 30 дней. Проверьте возможные изменения дорог и ограничений."
    : "";
}
