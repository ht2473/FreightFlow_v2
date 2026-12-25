import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowUpRight, MessageSquare, Pencil, Send } from "lucide-react";
import { useState } from "react";
import { problemMessage } from "@/shared/api/client";
import { dateTime } from "@/shared/format";
import { Button, Section, Skeleton, TextArea } from "@/shared/ui";
import { ConfirmDelete } from "@/shared/ui/ConfirmDelete";
import { type Comment, type Discussion as Feed, freshness, request, type Space, type Thread, useChange } from "./api";
import s from "./workspaces.module.css";

export function Threads({ space, threads }: { space: Space; threads: Thread[] }) {
  return (
    <Section
      title={`Обсуждения · ${threads.length}`}
      description={
        space.role !== "reader" ? "Чтобы начать обсуждение, откройте карточку объекта и нажмите «Обсудить»." : undefined
      }
      actions={
        <Link className="btn btn-sm" to="/facilities">
          К объектам <ArrowUpRight size={15} aria-hidden />
        </Link>
      }
    >
      {threads.length === 0 ? (
        <p className={s.muted}>Здесь пока нет комментариев.</p>
      ) : (
        <ul className={s.list}>
          {threads.map((t) => (
            <li key={t.facilityId} className={s.item}>
              <span className={s.icon}>
                <MessageSquare size={18} aria-hidden />
              </span>
              <div className={s.content}>
                <Link to="/workspaces" search={{ space: space.id, facility: t.facilityId }}>
                  {t.name}
                </Link>
                <p className={s.muted}>
                  Комментариев {t.count} · {dateTime(t.latest)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function EditComment({
  space,
  facility,
  comment,
  close,
}: {
  space: Space;
  facility: string;
  comment?: Comment;
  close?: () => void;
}) {
  const [body, setBody] = useState(comment?.body ?? "");
  const change = useChange();
  function send() {
    change.mutate(
      { space: space.id, action: comment ? "edit_comment" : "comment", target: comment?.id ?? facility, body },
      {
        onSuccess: () => {
          setBody("");
          close?.();
        },
      },
    );
  }
  return (
    <div className={s.stack}>
      <TextArea
        rows={3}
        label={comment ? "Изменить комментарий" : `Сообщение для участников «${space.name}»`}
        value={body}
        isDisabled={change.isPending}
        maxLength={2000}
        onChange={setBody}
        description={`${body.length} из 2 000`}
      />
      <div className={s.actions}>
        {close && (
          <Button size="sm" onPress={close}>
            Отмена
          </Button>
        )}
        <Button
          variant="primary"
          size="sm"
          isDisabled={change.isPending || !body.trim() || body.trim() === comment?.body}
          onPress={send}
        >
          <Send size={14} aria-hidden />
          {comment ? "Сохранить" : "Отправить"}
        </Button>
      </div>
    </div>
  );
}

export function Discussion({ space, facility, userId }: { space: Space; facility: string; userId: string }) {
  const [edit, setEdit] = useState<string>();
  const change = useChange();
  const feed = useInfiniteQuery({
    queryKey: ["workspaces", space.id, "facility", facility],
    queryFn: ({ signal, pageParam }) =>
      request<Feed>(
        `${space.id}/facilities/${encodeURIComponent(facility)}${pageParam ? `?before=${pageParam}` : ""}`,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next,
    ...freshness,
  });
  const current = feed.data?.pages[0];
  const comments = feed.data?.pages.flatMap((page) => page.comments) ?? [];
  const post = current?.active && space.role !== "reader";
  return (
    <Section
      title={current?.name ?? "Обсуждение объекта"}
      description={space.name}
      actions={
        <>
          <Link className="btn btn-sm" to="/workspaces" search={{ space: space.id }}>
            <ArrowLeft size={14} aria-hidden />К списку
          </Link>
          {current && (
            <Link className="btn btn-sm" to="/facilities/$facilityId" params={{ facilityId: facility }}>
              Объект
              <ArrowUpRight size={14} aria-hidden />
            </Link>
          )}
        </>
      }
    >
      <div className={s.stack}>
        {feed.isError ? (
          <p role="alert">{problemMessage(feed.error)}</p>
        ) : !current ? (
          <Skeleton height={160} />
        ) : (
          <>
            {post ? (
              <EditComment space={space} facility={facility} />
            ) : (
              <p className={s.muted}>
                {current.active
                  ? "Комментарии могут оставлять редакторы и владелец."
                  : "Объект больше не активен. Обсуждение закрыто."}
              </p>
            )}
            {comments.length === 0 ? (
              <p className={s.muted}>Комментариев пока нет.</p>
            ) : (
              <ul className={s.list}>
                {comments.map((c) => {
                  const own = c.authorId === userId;
                  return (
                    <li key={c.id} className={s.comment}>
                      <div className={s.row}>
                        <div className={s.content}>
                          <strong>{c.author}</strong>
                          <p className={s.muted}>
                            {dateTime(c.createdAt)}
                            {c.editedAt && ` · изменено ${dateTime(c.editedAt)}`}
                          </p>
                        </div>
                        <div className={s.actions}>
                          {own && post && edit !== c.id && (
                            <Button size="sm" onPress={() => setEdit(c.id)}>
                              <Pencil size={14} aria-hidden />
                              Изменить
                            </Button>
                          )}
                          {(own || space.role === "owner") && (
                            <ConfirmDelete
                              label="Удалить комментарий"
                              description="Комментарий исчезнет из обсуждения у всех участников."
                              pending={change.isPending}
                              onConfirm={() =>
                                change.mutate({ space: space.id, action: "delete_comment", target: c.id })
                              }
                            />
                          )}
                        </div>
                      </div>
                      {edit === c.id && own && post ? (
                        <EditComment space={space} facility={facility} comment={c} close={() => setEdit(undefined)} />
                      ) : (
                        <p className={s.body}>{c.body}</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {feed.hasNextPage && (
              <Button isDisabled={feed.isFetchingNextPage} onPress={() => void feed.fetchNextPage()}>
                Показать предыдущие комментарии
              </Button>
            )}
          </>
        )}
      </div>
    </Section>
  );
}
