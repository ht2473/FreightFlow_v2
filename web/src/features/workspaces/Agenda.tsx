import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AlarmClock, ClipboardCheck, ListTodo } from "lucide-react";
import { useState } from "react";
import { problemMessage } from "@/shared/api/client";
import { dateTime } from "@/shared/format";
import { Button, Section, Skeleton } from "@/shared/ui";
import { freshness, request, type Space, spaceLabel } from "./api";
import s from "./workspaces.module.css";

type Assignment = { space: string; project: string; name: string; tasks: number; late: number; reviews: number };
type Incoming = {
  space: string;
  project: string;
  name: string;
  id: string;
  author: string;
  time: string;
  body: string;
};

export function Agenda({ spaces }: { spaces: Space[] }) {
  const qc = useQueryClient();
  const inbox = useQuery({
    queryKey: ["workspaces", "inbox"],
    queryFn: ({ signal }) => request<Incoming[]>("inbox", signal),
    ...freshness,
  });
  const read = useMutation({
    mutationFn: ({ space, project, id }: Incoming) =>
      request(`${space}/project/${project}`, undefined, { project: { op: "read", id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["workspaces", "inbox"] }),
  });
  const [allMessages, toggleMessages] = useState(false);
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
  const incoming = inbox.data ?? [];
  if (!rows.length && !incoming.length && !inbox.isError) return null;
  const names = new Map(spaces.map((w) => [w.id, spaceLabel(w)]));
  return (
    <Section
      title="Моя работа"
      description="Задачи, согласования и ответы из всех рабочих пространств. Сроки считаются по Москве."
    >
      <div className={s.stack}>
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
        {inbox.isError && <p role="alert">{problemMessage(inbox.error)}</p>}
        {read.isError && <p role="alert">{problemMessage(read.error)}</p>}
        {incoming.length > 0 && (
          <>
            <strong>Упоминания и ответы · {incoming.length === 50 ? "50+" : incoming.length}</strong>
            <ul className={s.list}>
              {incoming.slice(0, allMessages ? undefined : 3).map((item) => (
                <li className={s.item} key={item.id}>
                  <div className={s.content}>
                    <strong>{item.author}</strong> · {item.name}
                    <p className={s.muted}>
                      {names.get(item.space)} · {dateTime(item.time)}
                    </p>
                    <p>{item.body}</p>
                  </div>
                  <div className={s.actions}>
                    <Link
                      className="btn btn-sm"
                      to="/workspaces"
                      search={{ space: item.space, project: item.project, focus: "chat", thread: item.id }}
                    >
                      К обсуждению
                    </Link>
                    <Button size="sm" isDisabled={read.isPending} onPress={() => read.mutate(item)}>
                      Прочитано
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            {incoming.length > 3 && (
              <Button size="sm" onPress={() => toggleMessages(!allMessages)}>
                {allMessages ? "Свернуть" : "Показать остальные"}
              </Button>
            )}
          </>
        )}
      </div>
    </Section>
  );
}
