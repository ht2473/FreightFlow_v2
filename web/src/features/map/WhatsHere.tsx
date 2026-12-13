import { Link } from "@tanstack/react-router";
import { Copy, Link2, Route, X } from "lucide-react";
import { $api } from "@/shared/api/client";
import { Button, IconButton, Skeleton } from "@/shared/ui";
import { toast } from "@/shared/ui/toast";
import s from "./map.module.css";

/** «Что здесь»: ближайший адрес в 50 м, район и координаты места на карте. */
export function WhatsHere({ point, onClose }: { point: [number, number]; onClose: () => void }) {
  const [lon, lat] = point;
  const rev = $api.useQuery("get", "/geocode/reverse", { params: { query: { lon, lat } } }, { staleTime: 300_000 });
  const address = rev.data?.find((h) => h.kind === "address");
  const district = rev.data?.find((h) => h.kind === "territory");
  const coords = lat.toFixed(5) + ", " + lon.toFixed(5);
  const from = `${lon.toFixed(5)},${lat.toFixed(5)}`;
  return (
    <section className={`${s.float} ${s.here}`} aria-label="Что здесь">
      <header className={s.areaHead}>
        <h2>Что здесь?</h2>
        <IconButton label="Закрыть" onPress={onClose}>
          <X size={16} />
        </IconButton>
      </header>
      {rev.isPending ? (
        <Skeleton height={40} />
      ) : (
        <dl className={s.areaFacts}>
          <dt>Адрес</dt>
          <dd>
            {rev.isError ? (
              <Button size="sm" onPress={() => void rev.refetch()}>
                Повторить поиск
              </Button>
            ) : address ? (
              address.title
            ) : (
              "Не найден в радиусе 50 м"
            )}
          </dd>
          {district && (
            <>
              <dt>Территория</dt>
              <dd>
                <Link to="/territories/$territoryId" params={{ territoryId: district.ref }}>
                  {district.title}
                </Link>
              </dd>
            </>
          )}
          <dt>Координаты</dt>
          <dd className="num">{coords}</dd>
        </dl>
      )}
      <div className={s.drawActions}>
        <Button
          size="sm"
          aria-label="Копировать координаты"
          onPress={async () => {
            try {
              await navigator.clipboard.writeText(coords);
              toast.success("Координаты точки скопированы");
            } catch {
              toast.error("Скопируйте координаты вручную");
            }
          }}
        >
          <Copy aria-hidden size={14} /> Координаты
        </Button>
        <Button
          size="sm"
          onPress={async () => {
            const url = new URL(location.href);
            url.searchParams.set("pin", from);
            url.searchParams.set("c", from);
            url.searchParams.delete("pt");
            try {
              await navigator.clipboard.writeText(url.href);
              toast.success("Ссылка на точку скопирована");
            } catch {
              toast.error("Браузер запретил копирование ссылки");
            }
          }}
        >
          <Link2 aria-hidden size={14} /> Ссылка на точку
        </Button>
        <Link to="/network" search={{ from, name: address?.title }} className="btn btn-sm">
          <Route size={14} aria-hidden /> Маршрут отсюда
        </Link>
      </div>
    </section>
  );
}
