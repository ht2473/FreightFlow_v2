import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BellOff, BellPlus } from "lucide-react";
import { useRegistry } from "@/shared/registry";
import { Button, Section, Skeleton } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import s from "./watch.module.css";

type Watched = { id: string; title: string; address: string | null };
const useWatches = () => useRegistry<Watched[]>("watch");

export function WatchButton({ id }: { id: string }) {
  const qc = useQueryClient();
  const watches = useWatches();
  const active = watches.data?.some((w) => w.id === id);
  const change = useMutation({
    mutationFn: async (on: boolean) => {
      const res = await fetch("/api/registry/watch/" + id, {
        method: "POST",
        headers: { "X-FreightFlow-Action": "personal", "Content-Type": "application/json" },
        body: JSON.stringify(on),
      });
      if (!res.ok) throw Error();
    },
    onSuccess: async (_, on) => {
      await qc.invalidateQueries({ queryKey: ["registry", "watch"] });
      toast.success(on ? "Изменения объекта появятся в уведомлениях" : "Подписка на объект отменена");
    },
    onError: () => toast.error("Не удалось изменить подписку. Повторите попытку."),
  });
  if (watches.isError)
    return (
      <Button size="sm" onPress={() => void watches.refetch()}>
        Проверить подписку
      </Button>
    );
  return (
    <Button size="sm" isDisabled={change.isPending || !watches.data} onPress={() => change.mutate(!active)}>
      {active ? <BellOff size={15} aria-hidden /> : <BellPlus size={15} aria-hidden />}
      {active ? "Отписаться" : "Подписаться"}
    </Button>
  );
}

export function FacilitySubscriptions() {
  const watches = useWatches();
  return (
    <Section title="Изменения объектов">
      <p className={s.hint}>
        Нажмите «Подписаться» в карточке объекта. При изменении адреса, площади или других данных в реестре придёт
        уведомление в системе.
      </p>
      {watches.isPending ? (
        <Skeleton height={36} />
      ) : watches.isError ? (
        <Button onPress={() => void watches.refetch()}>Загрузить подписки</Button>
      ) : watches.data.length ? (
        <ul className={s.list}>
          {watches.data.map((w) => (
            <li key={w.id}>
              <div>
                <Link to="/facilities/$facilityId" params={{ facilityId: w.id }}>
                  {w.title}
                </Link>
                {w.address && w.address !== w.title && <div className={s.hint}>{w.address}</div>}
              </div>
              <WatchButton id={w.id} />
            </li>
          ))}
        </ul>
      ) : (
        <Link to="/facilities">Выбрать объект в реестре</Link>
      )}
    </Section>
  );
}
