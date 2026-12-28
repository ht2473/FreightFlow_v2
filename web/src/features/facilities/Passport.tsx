import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { DoorOpen, MapPin, Route, Truck } from "lucide-react";
import { useState } from "react";
import { $api, problemMessage, type Schemas } from "@/shared/api/client";
import { can, useMe } from "@/shared/auth";
import { date, num } from "@/shared/format";
import { useRegistry } from "@/shared/registry";
import { Badge, Button, Modal, Select, Skeleton, TextArea, TextField } from "@/shared/ui";
import { CopyValue } from "@/shared/ui/CopyValue";
import { toast } from "@/shared/ui/toast";
import { formatCenter } from "../map/state";
import { restrictionText } from "../network/labels";
import { type Approaches, accessType, exceeds, type Gate, parseGate, roadClass } from "./approaches";
import s from "./facilities.module.css";
import { distance, poiLabel, targetShort } from "./labels";

type NewGate = Pick<Gate, "lon" | "lat" | "name" | "instructions" | "evidence">;
type Props = { c: Schemas["FacilityCard"]; picked?: string; clearPick?: () => void; onChange: (tab: string) => void };

function PointLinks({ lon, lat, name, route }: { lon: number; lat: number; name: string; route: boolean }) {
  const point = formatCenter(lon, lat);
  return (
    <div className={s.actions}>
      <Link
        className="btn btn-sm"
        to="/map"
        search={{
          pin: point,
          c: point,
          z: 17,
          pt: name.slice(0, 200),
          l: "facility_areas,facilities,restrictions,road_works,truck_parking",
        }}
      >
        <MapPin size={14} aria-hidden />
        На карте
      </Link>
      {route && (
        <Link className="btn btn-sm" to="/network" search={{ mode: "route", to: point, name: name.slice(0, 300) }}>
          <Route size={14} aria-hidden />
          Маршрут к точке
        </Link>
      )}
    </div>
  );
}

export function Passport({ c, picked, clearPick, onChange }: Props) {
  const me = useMe();
  const edit = can(me.data, "registry.curate");
  const route = can(me.data, "routing.use");
  const f = c.facility;
  const path = `approaches?id=${f.id}`;
  const data = useRegistry<Approaches>(path);
  const qc = useQueryClient();
  const [form, setForm] = useState(false);
  const [retire, setRetire] = useState<Gate>();
  const [selected, select] = useState("truck_20");
  const profiles = $api.useQuery("get", "/routing/profiles", {}, { enabled: route, staleTime: 60000 });
  const options =
    profiles.data?.map((p) => ({ id: p.code, label: p.name })) ??
    Array.from(new Map(c.access.map((a) => [a.profile, a.profileName])), ([id, label]) => ({ id, label }));
  const code = options.find((o) => o.id === selected)?.id ?? options[0]?.id;
  const profile = profiles.data?.find((p) => p.code === code);
  const reach = c.access.filter((a) => a.profile === code);
  const nearby = c.nearby.slice().sort((a, b) => a.distanceM - b.distanceM);
  const close = () => {
    clearPick?.();
    setForm(false);
    setRetire(undefined);
  };
  const change = useMutation({
    mutationFn: async (body: NewGate | { revoke: string }) => {
      const res = await fetch(`/api/registry/gates/${f.id}`, {
        method: "POST",
        headers: { "X-FreightFlow-Action": "personal", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw await res.json().catch(() => null);
    },
    onSuccess: async (_, body) => {
      await qc.invalidateQueries({ queryKey: ["registry", path] });
      close();
      toast.success("revoke" in body ? "Въезд отозван" : "Въезд добавлен в паспорт");
    },
    onError: (err) => toast.error(problemMessage(err)),
  });
  const active = data.data?.gates.filter((g) => !g.revoked) ?? [];
  const archive = data.data?.gates.filter((g) => g.revoked) ?? [];
  const roads = data.data?.roads ?? [];
  return (
    <div className={s.stack}>
      <div className={s.passport}>
        <strong>
          <DoorOpen size={16} aria-hidden /> Въезды на территорию
        </strong>
        {data.isPending ? (
          <Skeleton height={56} />
        ) : data.isError ? (
          <Button size="sm" onPress={() => void data.refetch()}>
            Повторить загрузку въездов и дорог
          </Button>
        ) : (
          <>
            {!active.length && <p>Редакторы пока не указали ворота. Уточните место въезда у получателя.</p>}
            {active.map((g) => (
              <div className={s.stop} key={g.id}>
                <strong>{g.name}</strong>
                {g.instructions && <p>{g.instructions}</p>}
                <p className={s.muted}>
                  {g.evidence} · {date(g.time)}
                </p>
                <div className={s.actions}>
                  {g.lat.toFixed(5)}, {g.lon.toFixed(5)}
                  <CopyValue value={`${g.lat.toFixed(5)}, ${g.lon.toFixed(5)}`} label="Координаты въезда" compact />
                </div>
                <PointLinks lon={g.lon} lat={g.lat} name={`${f.name ?? f.typeName} · ${g.name}`} route={route} />
                {edit && (
                  <Button size="sm" variant="ghost" onPress={() => setRetire(g)}>
                    Отозвать въезд
                  </Button>
                )}
              </div>
            ))}
            {edit && c.status === "active" && active.length < 8 && (
              <>
                <div className={s.actions}>
                  <Button size="sm" onPress={() => setForm(true)}>
                    Добавить въезд
                  </Button>
                </div>
                {clearPick && <p className={s.muted}>Можно выбрать точку нажатием на карту объекта.</p>}
              </>
            )}
            {archive.length > 0 && (
              <details className="explanation">
                <summary className="disclosure">Отозванные въезды</summary>
                {archive.map((g) => (
                  <p key={g.id}>
                    {g.name} · отозван {date(g.revoked)}
                  </p>
                ))}
              </details>
            )}
          </>
        )}
      </div>
      <div className={s.passport}>
        <strong>
          <Truck size={16} aria-hidden /> Доступность и ограничения
        </strong>
        {options.length > 0 && (
          <Select label="Профиль для проверки" options={options} value={code ?? null} onChange={select} />
        )}
        {profile && (
          <p className={s.muted}>
            РММ {num(profile.grossT, 2)} т · На ось {num(profile.axleLoadT, 2)} т · Длина, ширина, высота{" "}
            {num(profile.lengthM, 2)} × {num(profile.widthM, 2)} × {num(profile.heightM, 2)} м
          </p>
        )}
        {reach.length ? (
          <div className={s.actions}>
            {reach.map((a) => (
              <Badge key={a.target} tone="info">
                {targetShort[a.target]} · {a.minutes !== undefined ? `${num(a.minutes)} мин` : "нет пути"}
              </Badge>
            ))}
          </div>
        ) : (
          <p className={s.muted}>Для этого профиля нет расчёта доступности.</p>
        )}
        <p className={s.muted}>
          Время рассчитано от точки реестра без учёта пропусков. Профиль для маршрута выбирается отдельно в
          «Транспортной сети».
        </p>
        <div className={s.actions}>
          <Button size="sm" onPress={() => onChange("restrictions")}>
            Ограничения рядом · {c.restrictions.length}
          </Button>
          <Button size="sm" onPress={() => onChange("works")}>
            Работы · {c.works.length}
          </Button>
        </div>
      </div>
      {data.data && (
        <div className={s.passport}>
          <strong>Ближайшие улицы и проезды</strong>
          <p className={s.muted}>
            До четырёх участков в 500 м по прямой от точки объекта. Близость дороги не подтверждает въезд или разрешение
            на проезд.
          </p>
          {!roads.length && <p>В этом радиусе подходящих участков в базе нет.</p>}
          {roads.map((r) => (
            <div className={s.stop} key={r.id}>
              <strong>
                {r.name || roadClass[r.class]} · {r.distance} м
              </strong>
              <p className={s.muted}>
                {[
                  r.name && roadClass[r.class],
                  r.oneway && "Одностороннее движение",
                  r.access && accessType[r.access],
                  `OSM · ${date(r.seen)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {r.closures > 0 && (
                <div>
                  <Badge tone="warn">Работы с перекрытием · {r.closures}</Badge>
                </div>
              )}
              {r.rules.map((rule) => (
                <div key={rule.kind}>
                  {exceeds(rule, profile) && <Badge tone="warn">Выше предела</Badge>}{" "}
                  {rule.kind === "hgv_destination"
                    ? "Грузовые только к месту назначения"
                    : restrictionText({
                        kind: rule.kind,
                        value: rule.value,
                        street: "",
                        origins: [],
                        segments: 1,
                        lengthM: 0,
                      })}
                  {rule.directional && " · В одном направлении"}
                  {rule.condition && ` · ${rule.condition}`}
                </div>
              ))}
              <PointLinks
                lon={r.lon}
                lat={r.lat}
                name={r.name || roadClass[r.class] || "Участок дороги"}
                route={route}
              />
            </div>
          ))}
        </div>
      )}
      <div className={s.passport}>
        <strong>Инфраструктура в 3 км</strong>
        <p className={s.muted}>Ближайший объект каждого типа. Расстояния по прямой.</p>
        {!nearby.length && <p>В этом радиусе объекты не найдены.</p>}
        {nearby.map((p) => (
          <div className={s.stop} key={p.kind}>
            <strong>
              {poiLabel[p.kind] ?? p.kind} · {distance(p.distanceM)}
            </strong>
            {p.name && <p>{p.name}</p>}
            <PointLinks {...p.point} name={p.name ?? poiLabel[p.kind] ?? p.kind} route={route} />
          </div>
        ))}
      </div>
      {edit && c.status === "active" && (form || picked) && (
        <GateForm picked={picked} pending={change.isPending} save={(v) => change.mutate(v)} close={close} />
      )}
      {edit && retire && (
        <Modal
          title="Отозвать въезд?"
          description={retire.name}
          isOpen
          onOpenChange={close}
          actions={
            <>
              <Button onPress={close}>Отмена</Button>
              <Button
                variant="danger"
                isDisabled={change.isPending}
                onPress={() => change.mutate({ revoke: retire.id })}
              >
                Отозвать
              </Button>
            </>
          }
        >
          Точка останется в истории. Для маршрутов она больше не будет предлагаться.
        </Modal>
      )}
    </div>
  );
}

function GateForm({
  picked,
  pending,
  save,
  close,
}: {
  picked?: string;
  pending: boolean;
  save: (v: NewGate) => void;
  close: () => void;
}) {
  const [name, setName] = useState("");
  const [evidence, setEvidence] = useState("");
  const [instructions, setInstructions] = useState("");
  const [point, setPoint] = useState(picked ?? "");
  const coords = parseGate(point);
  return (
    <Modal
      title="Новый въезд"
      description="Точку увидят все пользователи реестра. Уточните координаты, условия проезда и источник сведений."
      isOpen
      onOpenChange={close}
      actions={
        <>
          <Button onPress={close}>Отмена</Button>
          <Button
            variant="primary"
            isDisabled={!name.trim() || !evidence.trim() || !coords || pending}
            onPress={() => coords && save({ name, evidence, instructions, ...coords })}
          >
            Добавить
          </Button>
        </>
      }
    >
      <div className={s.stack}>
        <TextField label="Название ворот или КПП" value={name} onChange={setName} maxLength={80} isRequired />
        <TextField
          label="Широта, долгота"
          value={point}
          onChange={setPoint}
          maxLength={50}
          isRequired
          description="До 1,5 км от объекта. Например, 55.74021, 37.62901"
          errorMessage={
            point && !coords ? "Сначала укажите широту, затем долготу. Проверьте границы карты." : undefined
          }
        />
        <TextField
          label="Источник подтверждения"
          value={evidence}
          onChange={setEvidence}
          maxLength={200}
          isRequired
          description="Например, схема проезда склада с датой проверки."
        />
        <TextArea
          label="Условия въезда"
          value={instructions}
          onChange={setInstructions}
          maxLength={500}
          rows={3}
          description="Не указывайте коды доступа и личные данные."
        />
      </div>
    </Modal>
  );
}
