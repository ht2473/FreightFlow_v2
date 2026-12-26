import type { Role } from "./api";

export const statuses = {
  todo: "В плане",
  doing: "В работе",
  done: "Готово",
  review: "На согласовании",
  approved: "Согласовано",
  rejected: "На доработку",
  archived: "В архиве",
};
export const priorities = { high: "Высокий", normal: "Обычный", low: "Низкий" };
export const changeLabels = {
  create: "Создание",
  edit: "Правка",
  approve: "Согласование",
  reject: "Возврат на доработку",
  archive: "В архив",
  restore: "Восстановление",
};
export type Card = {
  kind: "task" | "material" | "message";
  title: string;
  body: string;
  status: keyof typeof statuses | "";
  priority: keyof typeof priorities | "";
  due: string;
  assignee?: string;
  mention?: string;
  parent?: string;
  publication?: string;
  link: string;
};
export type Activity = {
  id: string;
  version: number;
  action: keyof typeof changeLabels;
  time: string;
  author: string;
  reason: string;
};
export type Revision = Activity & { card: Card };
export type Board = {
  sequence: number;
  unchanged?: boolean;
  project: { id: string; name: string; role: Role; subscription: string };
  members: { id: string; access: string; online: boolean }[];
  cards: Revision[];
  activity: Activity[];
};
export type Operation = {
  op: keyof typeof changeLabels | "access" | "subscribe" | "rename" | "delete";
  id?: string;
  version?: number;
  card?: Card;
  restore?: number;
  value?: string;
};
export type Submit = (op: Operation, done?: () => void) => void;

export function localLink(raw: string, origin: string) {
  try {
    const u = new URL(raw.trim(), origin);
    if (u.origin !== origin || u.username || u.password || u.hash) return "";
    if (u.pathname === "/network" && u.searchParams.get("trip")) return u.pathname + u.search;
    if (u.pathname === "/map" && ["c", "open", "l", "pin"].some((k) => u.searchParams.has(k)))
      return u.pathname + u.search;
  } catch {
    return "";
  }
  return "";
}

export function visibleTasks(items: Revision[], mine: string, query: string) {
  const q = query.toLocaleLowerCase("ru").trim();
  const weight = { high: 0, normal: 1, low: 2, "": 3 };
  const byDue = (a: string, b: string) => (a === b ? 0 : !b || (a && a < b) ? -1 : 1);
  return items
    .filter(
      ({ card: c }) =>
        c.kind === "task" &&
        c.status !== "archived" &&
        (!mine || c.assignee === mine) &&
        (!q || [c.title, c.body].some((t) => t.toLocaleLowerCase("ru").includes(q))),
    )
    .sort(({ card: a }, { card: b }) => weight[a.priority] - weight[b.priority] || byDue(a.due, b.due));
}
export function monthGrid(month: string) {
  const [year, m] = month.split("-").map(Number);
  if (!year || !m || m > 12) return [];
  const offset = (new Date(Date.UTC(year, m - 1, 1)).getUTCDay() + 6) % 7;
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return Array.from({ length: offset + last }, (_, i) =>
    i < offset ? `gap-${i}` : `${month}-${String(i - offset + 1).padStart(2, "0")}`,
  );
}
export function emptyCard(kind: Card["kind"]): Card {
  return {
    kind,
    title: "",
    body: "",
    status: kind === "task" ? "todo" : "",
    priority: kind === "task" ? "normal" : "",
    due: "",
    link: "",
  };
}
