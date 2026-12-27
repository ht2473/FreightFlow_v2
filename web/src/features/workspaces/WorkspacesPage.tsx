import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Download, FileText, FlaskConical, Plus, RefreshCw, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Guard } from "@/app/Guard";
import { problemMessage } from "@/shared/api/client";
import { useMe } from "@/shared/auth";
import { dateTime } from "@/shared/format";
import { Badge, Button, EmptyState, PageHeader, Section, Select, Skeleton } from "@/shared/ui";
import { ConfirmDelete } from "@/shared/ui/ConfirmDelete";
import { Agenda } from "./Agenda";
import {
  base,
  currentSpace,
  type Details,
  freshness,
  type Publication,
  request,
  roles,
  type Space,
  spaceOptions,
  useChange,
  useSpaces,
} from "./api";
import { Discussion, Threads } from "./Discussion";
import { CreateSpace, ManageSpace } from "./ManageSpace";
import { Projects } from "./Projects";
import s from "./workspaces.module.css";

export function WorkspacesPage() {
  return (
    <Guard permission="map.view">
      <Spaces />
    </Guard>
  );
}

function Spaces() {
  const [creating, setCreating] = useState(false);
  const search = useSearch({ from: "/workspaces" });
  const navigate = useNavigate({ from: "/workspaces" });
  const list = useSpaces();
  const qc = useQueryClient();
  const all = list.data ?? [];
  const userId = useMe().data?.id;
  const current = currentSpace(all, search, qc.getQueryData<string>(["lastWorkspace", userId]));
  const currentId = current?.id;
  useEffect(() => {
    if (userId && currentId) qc.setQueryData(["lastWorkspace", userId], currentId);
  }, [qc, userId, currentId]);
  const select = (space?: string) =>
    void navigate({ search: { space, facility: search.facility, resource: search.resource } });
  return (
    <>
      <PageHeader
        title="Рабочие пространства"
        illustration="workspaces"
        actions={
          <Button variant="primary" size="sm" isDisabled={!list.isSuccess} onPress={() => setCreating(true)}>
            <Plus size={15} aria-hidden />
            Создать пространство
          </Button>
        }
      />
      <div className={s.stack}>
        {list.isPending ? (
          <Skeleton height={150} />
        ) : list.isError ? (
          <div role="alert" className="notice notice-error">
            {problemMessage(list.error)}
            <Button onPress={() => void list.refetch()}>Повторить</Button>
          </div>
        ) : !all.length ? (
          <Section>
            <EmptyState icon={<Users size={24} />} title="Соберите команду">
              Создайте пространство для общих отчётов, сценариев и обсуждений объектов. Чтобы присоединиться к
              существующей группе, передайте свой адрес электронной почты владельцу.
            </EmptyState>
          </Section>
        ) : (
          <>
            <Section>
              <div className={s.controls}>
                <div className={s.selector}>
                  <Select
                    label="Организация и пространство"
                    options={spaceOptions(all)}
                    value={current?.id ?? null}
                    onChange={select}
                  />
                </div>
                <div className={s.row}>
                  {current && <Badge tone="info">{roles[current.role]}</Badge>}
                  <Button onPress={() => void qc.invalidateQueries({ queryKey: ["workspaces"] })}>
                    <RefreshCw size={14} aria-hidden />
                    Обновить
                  </Button>
                </div>
              </div>
            </Section>
            {!search.project && !search.resource && !search.facility && !search.shift && <Agenda spaces={all} />}
            {current ? (
              <Contents
                key={current.id}
                space={current}
                facility={search.facility}
                removed={() => void navigate({ search: {}, replace: true })}
              />
            ) : (
              !list.isFetching && (
                <p role="status">
                  {search.space
                    ? "Пространство недоступно. Выберите другое из списка."
                    : "Выберите пространство, чтобы обсудить объект с нужной командой."}
                </p>
              )
            )}
          </>
        )}
      </div>
      {creating && <CreateSpace spaces={all} created={select} close={() => setCreating(false)} />}
    </>
  );
}

function Contents({ space, facility, removed }: { space: Space; facility?: string; removed: () => void }) {
  const me = useMe().data;
  const search = useSearch({ from: "/workspaces" });
  const details = useQuery({
    queryKey: ["workspaces", space.id],
    queryFn: ({ signal }) => request<Details>(space.id, signal),
    ...freshness,
  });
  if (details.isError)
    return (
      <p role="alert" className="notice notice-error">
        {problemMessage(details.error)}
      </p>
    );
  if (!details.data || !me) return <Skeleton height={200} />;
  const { threads, members, publications } = details.data;
  const role = members.find((m) => m.id === me.id)?.role;
  if (!role) return null;
  const active = { ...space, role };
  return (
    <>
      {!facility && <Projects details={details.data} space={active} userId={me.id} />}
      {(!search.project || facility) && (
        <div className={s.columns}>
          <div className={s.stack}>
            {facility ? (
              <Discussion key={facility} space={active} facility={facility} userId={me.id} />
            ) : (
              <>
                <Materials space={active} items={publications} />
                <Threads space={active} threads={threads} />
              </>
            )}
          </div>
          <ManageSpace space={active} members={members} userId={me.id} removed={removed} />
        </div>
      )}
    </>
  );
}

function Materials({ space, items }: { space: Space; items: Publication[] }) {
  const change = useChange();
  return (
    <Section
      title={`Материалы · ${items.length}`}
      description={
        space.role === "reader"
          ? "Здесь видны публикации, доступные вашей роли в системе."
          : "Нажмите «Поделиться» у готового сценария или отчёта, чтобы открыть его команде."
      }
    >
      {!items.length ? (
        <p className={s.muted}>Доступных материалов пока нет.</p>
      ) : (
        <ul className={s.list}>
          {items.map((item) => (
            <li className={s.item} key={item.id}>
              <span aria-hidden className={s.icon}>
                {item.kind === "report" ? <FileText size={18} /> : <FlaskConical size={18} />}
              </span>
              <div className={s.content}>
                <strong>{item.title}</strong>
                <p className={s.muted}>
                  {item.kind === "report" ? item.format?.toUpperCase() : "Сценарий"} · {item.author}
                </p>
                {item.expiresAt && <p className={s.muted}>Доступен до {dateTime(item.expiresAt)}</p>}
              </div>
              <div className={s.actions}>
                {item.kind === "report" ? (
                  <a
                    className="btn btn-sm"
                    aria-label={`Скачать «${item.title}»`}
                    href={`${base}${space.id}/reports/${item.id}`}
                    download
                  >
                    <Download size={14} aria-hidden />
                    Скачать
                  </a>
                ) : (
                  <Link
                    className="btn btn-sm"
                    aria-label={`Открыть «${item.title}»`}
                    to="/scenarios/$scenarioId"
                    params={{ scenarioId: item.resourceId }}
                  >
                    Открыть
                  </Link>
                )}
                {item.canRemove && (
                  <ConfirmDelete
                    label={`Удалить публикацию «${item.title}»`}
                    description="Доступ через это пространство закроется. Оригинал останется у автора."
                    pending={change.isPending}
                    onConfirm={() => change.mutate({ space: space.id, action: "unpublish", target: item.id })}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
