import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Truck } from "lucide-react";
import { useState } from "react";
import { Guard } from "@/app/Guard";
import { isProblem, problemMessage } from "@/shared/api/client";
import { useMe } from "@/shared/auth";
import { Button, EmptyState, IconButton, PageHeader, Section, Select, Skeleton } from "@/shared/ui";
import { DriverDesk } from "./DriverDesk";
import { type Assignment, assignments, displayDate, drive } from "./dispatch";
import { useQueuedShifts } from "./driverQueue";
import s from "./fleet.module.css";

export default function DriverPage() {
  const user = useMe().data;
  return <Guard permission="fleet.drive">{user && <MyShifts key={user.id} user={user.id} />}</Guard>;
}

function MyShifts({ user }: { user: string }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState("");
  const pending = useQueuedShifts(user);
  const list = useQuery({
    queryKey: ["assignments", user],
    queryFn: ({ signal }) => assignments(signal),
    refetchInterval: 30000,
    gcTime: 0,
    retry: false,
  });
  const refused = isProblem(list.error) && [401, 403].includes(list.error.status);
  const shifts = refused ? [] : (list.data ?? []);
  const id = (a: Assignment) => `${a.space}/${a.date}`;
  const selected = shifts.find((a) => id(a) === picked) ?? shifts[0];
  // При переназначении рейс исчезнет из списка. Оставляем доступ к неотправленным отметкам.
  const orphaned = pending.filter((q) => !shifts.some((a) => a.space === q.space && a.date === q.day));
  return (
    <>
      <PageHeader title="Мои рейсы" subtitle="Задания на доставку · время московское" illustration="driver" />
      {list.isPending ? (
        <Skeleton height={160} />
      ) : (
        <>
          <Section>
            <div className={s.stack}>
              <div className={s.driverFilter}>
                <div className={s.grow}>
                  {selected && shifts.length > 1 ? (
                    <Select
                      label="Дата и рабочее пространство"
                      value={id(selected)}
                      options={shifts.map((a) => {
                        const count = pending.find((q) => a.space === q.space && a.date === q.day)?.count;
                        const status = a.active ? `Осталось рейсов · ${a.active}` : "Завершено";
                        return {
                          id: id(a),
                          label: `${displayDate(a.date)} · ${a.organization} / ${a.name} · ${status}${count ? ` · В очереди ${count}` : ""}`,
                        };
                      })}
                      onChange={setPicked}
                    />
                  ) : selected ? (
                    <>
                      <strong>Смена · {displayDate(selected.date)}</strong>
                      <span className={s.hint}>
                        {selected.organization} / {selected.name}
                      </span>
                    </>
                  ) : (
                    <strong>Назначения</strong>
                  )}
                </div>
                <IconButton
                  label="Обновить список"
                  isDisabled={list.isFetching}
                  onPress={() => {
                    void list.refetch();
                    void qc.invalidateQueries({ queryKey: ["driver", user] });
                  }}
                >
                  <RefreshCw size={17} aria-hidden />
                </IconButton>
              </div>
              {pending.map((q) => {
                const assignment = shifts.find((a) => a.space === q.space && a.date === q.day);
                if (!assignment || assignment === selected) return null;
                return (
                  <div className={s.item} key={id(assignment)}>
                    <span className={s.grow}>
                      {displayDate(q.day)} · {assignment.name} · Не отправлено отметок · {q.count}
                    </span>
                    <Button onPress={() => setPicked(id(assignment))}>Открыть смену</Button>
                  </div>
                );
              })}
              {list.isError && (
                <p role="alert" className="notice notice-error">
                  {problemMessage(list.error)}
                </p>
              )}
              {!selected && !list.isError && (
                <EmptyState title="Нет назначенных рейсов" icon={<Truck size={24} />}>
                  Когда диспетчер назначит вас водителем, здесь появятся машина, адреса и сроки доставки.
                </EmptyState>
              )}
              {selected && <MyTrip key={id(selected)} space={selected.space} day={selected.date} user={user} />}
            </div>
          </Section>
          {orphaned.map((q) => (
            <Section key={q.space + q.day} title={`Неотправленные отметки · ${displayDate(q.day)}`}>
              <DriverDesk board={undefined} space={q.space} day={q.day} driverOnly />
            </Section>
          ))}
        </>
      )}
    </>
  );
}

function MyTrip({ user, space, day }: { user: string; space: string; day: string }) {
  const current = useQuery({
    queryKey: ["driver", user, space, day],
    queryFn: ({ signal }) => drive(space, day, signal),
    retry: false,
    gcTime: 0,
    refetchInterval: 30000,
  });
  if (current.isPending) return <Skeleton height={220} />;
  const unavailable = isProblem(current.error) && [403, 404].includes(current.error.status);
  return (
    <div className={s.stack}>
      {current.isError && (
        <p role="alert" className="notice notice-info">
          {unavailable ? "Назначение недоступно. Обновите список рейсов." : problemMessage(current.error)}
        </p>
      )}
      {(current.data || unavailable) && (
        <DriverDesk board={unavailable ? undefined : current.data} space={space} day={day} driverOnly />
      )}
    </div>
  );
}
