import { ChartNoAxesCombined, Check, Database, Eye, type LucideIcon, Radio, ShieldCheck } from "lucide-react";
import { Guard } from "@/app/Guard";
import { $api } from "@/shared/api/client";
import { plural } from "@/shared/format";
import { usePageState } from "@/shared/pageTrail";
import { cellClass, Modal, PageHeader, Section, Skeleton, tableClass } from "@/shared/ui";
import s from "./admin.module.css";

const roleIcons: Record<string, LucideIcon> = {
  admin: ShieldCheck,
  analyst: ChartNoAxesCombined,
  operator: Radio,
  viewer: Eye,
  data_steward: Database,
};

function RoleLabel({ code, name }: { code: string; name: string }) {
  const Icon = roleIcons[code];
  return (
    <div className={s.roleLabel}>
      {Icon && <Icon aria-hidden size={17} strokeWidth={1.7} />}
      <span>{name}</span>
    </div>
  );
}

export function RolesPage() {
  return (
    <Guard permission="users.manage">
      <RoleMatrix />
    </Guard>
  );
}

/** Матрица «право × роль» встроенных ролей. */
function RoleMatrix() {
  const [selected, setSelected] = usePageState("selected", "");
  const [needle, setNeedle] = usePageState("needle", "");
  const roles = $api.useQuery("get", "/admin/roles");
  const perms = $api.useQuery("get", "/permissions", {}, { staleTime: Number.POSITIVE_INFINITY });

  const role = roles.data?.find((r) => r.code === selected);
  const rights = (perms.data ?? []).filter(
    (p) =>
      role?.permissions.includes(p.code) &&
      [p.title, p.code].join(" ").toLowerCase().includes(needle.trim().toLowerCase()),
  );
  return (
    <>
      <PageHeader illustration="policy" title="Роли и права" subtitle="Роли назначаются в разделе «Пользователи»" />
      <div className={s.roleCards}>
        {(roles.data ?? []).map((r) => (
          <div key={r.code} className={`card ${s.roleCard}`}>
            <RoleLabel code={r.code} name={r.name} />
            <div className={s.muted}>{r.description}</div>
            <button
              type="button"
              className={s.roleCount}
              onClick={() => {
                setNeedle("");
                setSelected(r.code);
              }}
            >
              {plural(r.permissions.length, "право", "права", "прав")} <span aria-hidden>→</span>
              <span className="visually-hidden"> · Права роли «{r.name}»</span>
            </button>
          </div>
        ))}
      </div>
      <Modal
        title={role?.name ?? "Права роли"}
        isOpen={!!role}
        onOpenChange={(o) => {
          if (!o) setSelected("");
        }}
      >
        <p>{role?.description}</p>
        <input
          className={`input ${s.rightSearch}`}
          type="search"
          aria-label="Поиск прав"
          placeholder="Название или код права"
          value={needle}
          onChange={(e) => setNeedle(e.target.value)}
        />
        {perms.isPending ? (
          "Загрузка…"
        ) : perms.isError ? (
          "Не удалось загрузить список прав"
        ) : rights.length === 0 ? (
          "Совпадений нет"
        ) : (
          <ul className={s.rights}>
            {rights.map((p) => (
              <li key={p.code}>
                {p.title}
                <code>{p.code}</code>
              </li>
            ))}
          </ul>
        )}
      </Modal>
      <Section flush>
        {roles.isPending || perms.isPending ? (
          <div className={s.pad}>
            <Skeleton height={36} />
          </div>
        ) : (
          // Широкая таблица прокручивается сама; область доступна с клавиатуры (стрелки прокрутки).
          // biome-ignore lint/a11y/noNoninteractiveTabindex: прокручиваемая область должна получать фокус
          <section className={s.scrollX} aria-label="Матрица прав по ролям" tabIndex={0}>
            <table className={tableClass} aria-label="Права по ролям" data-matrix="">
              <thead>
                <tr>
                  <th>Право</th>
                  {(roles.data ?? []).map((r) => (
                    <th key={r.code} className={cellClass.center}>
                      {r.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(perms.data ?? []).map((p) => (
                  <tr key={p.code}>
                    <td>
                      <div>{p.title}</div>
                      <code className={s.muted}>{p.code}</code>
                    </td>
                    {(roles.data ?? []).map((r) => (
                      <td key={r.code} className={cellClass.center}>
                        {r.permissions.includes(p.code) ? (
                          <Check size={16} className={s.yes} role="img" aria-label="Есть" />
                        ) : (
                          <span className={s.no}>
                            <span aria-hidden>—</span>
                            <span className="visually-hidden">Нет</span>
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </Section>
    </>
  );
}
