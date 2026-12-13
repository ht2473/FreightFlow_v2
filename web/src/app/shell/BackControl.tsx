import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { titleFor } from "@/app/nav";
import { trail } from "@/shared/pageTrail";
import s from "./shell.module.css";

function parentOf(path: string) {
  if (path.startsWith("/facilities/")) return "/facilities";
  if (path.startsWith("/territories/")) return "/territories";
  if (path === "/analytics/methods") return "/analytics";
  if (path === "/network/analysis") return "/network";
  if (path.startsWith("/scenarios/")) return "/scenarios";
  if (path.startsWith("/alerts/rules/")) return "/alerts";
}

function destination(path: string) {
  if (path === "/analytics/methods") return "Методики";
  if (path === "/facilities/compare") return "Сравнение";
  if (path === "/facilities/reports") return "Сообщения об объектах";
  if (path.startsWith("/facilities/")) return "Карточка объекта";
  if (path.startsWith("/territories/")) return "Карточка территории";
  if (path.startsWith("/scenarios/")) return "Результат сценария";
  return titleFor(path);
}

export function BackControl() {
  const router = useRouter();
  const { pathname, state } = useLocation();
  const previous = trail.previous(state.__TSR_index, pathname);
  const parent = parentOf(pathname);
  if (!previous && !parent) return null;
  const name =
    previous?.card && previous.path === pathname ? "Карточка объекта" : destination(previous?.path ?? parent ?? "");
  const content = (
    <>
      <ArrowLeft size={16} aria-hidden />
      <span>{name}</span>
    </>
  );
  return previous ? (
    <button
      className={s.back}
      type="button"
      aria-label={`Назад — ${name}`}
      title={`Назад — ${name}`}
      onClick={() => router.history.go(previous.delta)}
    >
      {content}
    </button>
  ) : (
    <Link className={s.back} to={parent} replace aria-label={`Перейти в раздел «${name}»`}>
      {content}
    </Link>
  );
}
