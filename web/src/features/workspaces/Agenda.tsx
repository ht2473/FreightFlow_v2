import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AlarmClock, ClipboardCheck, ListTodo } from "lucide-react";
import { useState } from "react";
import { problemMessage } from "@/shared/api/client";
import { Button, Section, Skeleton } from "@/shared/ui";
import { freshness, request, type Space, spaceLabel } from "./api";
import s from "./workspaces.module.css";

type Assignment = { space: string; project: string; name: string; tasks: number; late: number; reviews: number };

export function Agenda({ spaces }: { spaces: Space[] }) {
  const q = useQuery({
    queryKey: ["workspaces", "agenda"],
    queryFn: ({ signal }) => request<Assignment[]>("agenda", signal),
    ...freshness,
  });
  const [more, setMore] = useState(false);
  if (q.isError)
    return (
      <p role="alert" className="notice notice-error">
        {problemMessage(q.error)}
      </p>
    );
  if (!q.data) return <Skeleton height={80} />;
  const rows = q.data;
  if (!rows.length) return null;
  const names = new Map(spaces.map((w) => [w.id, spaceLabel(w)]));
  return (
    <Section title="Мои задачи и согласования" description="По всем рабочим пространствам. Сроки считаются по Москве.">
      <ul className={s.list}>
        {rows.slice(0, more ? undefined : 4).map(({ space, project, name, tasks, late, reviews }) => (
          <li className={s.item} key={project}>
            <div className={s.content}>
              <strong>{name}</strong>
              <p className={s.muted}>{names.get(space)}</p>
            </div>
            <div className={s.actions}>
              {tasks > 0 && (
                <Link className="btn btn-sm" to="/workspaces" search={{ space, project, focus: "mine" }}>
                  <ListTodo size={15} aria-hidden />
                  Открыто · {tasks}
                </Link>
              )}
              {late > 0 && (
                <Link className="btn btn-sm" to="/workspaces" search={{ space, project, focus: "late" }}>
                  <AlarmClock size={15} aria-hidden />
                  Просрочено · {late}
                </Link>
              )}
              {reviews > 0 && (
                <Link className="btn btn-sm" to="/workspaces" search={{ space, project, focus: "review" }}>
                  <ClipboardCheck size={15} aria-hidden />
                  Согласовать · {reviews}
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
      {rows.length > 4 && (
        <Button size="sm" onPress={() => setMore(!more)}>
          {more ? "Свернуть" : `Все проекты · ${rows.length}`}
        </Button>
      )}
    </Section>
  );
}
