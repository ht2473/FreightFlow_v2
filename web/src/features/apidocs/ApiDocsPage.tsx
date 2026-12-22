import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { Guard } from "@/app/Guard";
import { Badge, Button, Section, Select, Skeleton, TextField } from "@/shared/ui";
import { useDebounced } from "@/shared/useDebounced";
import s from "./apidocs.module.css";
import { Example, QuickStart } from "./QuickStart";

/** Часть спецификации OpenAPI, нужная странице. */
interface SchemaObj {
  $ref?: string;
  type?: string | string[];
  format?: string;
  description?: string;
  enum?: unknown[];
  items?: SchemaObj;
  properties?: Record<string, SchemaObj>;
  required?: string[];
  allOf?: SchemaObj[];
  additionalProperties?: boolean | SchemaObj;
  minimum?: number;
  maximum?: number;
  default?: unknown;
}

interface Param {
  $ref?: string;
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  schema?: SchemaObj;
}

interface Operation {
  operationId: string;
  summary?: string;
  description?: string;
  tags?: string[];
  "x-permission"?: string;
  parameters?: Param[];
  requestBody?: { content?: Record<string, { schema?: SchemaObj }> };
  responses?: Record<string, { $ref?: string; description?: string; content?: Record<string, { schema?: SchemaObj }> }>;
}

interface Spec {
  info: { title: string; version: string; description?: string };
  tags?: { name: string; description?: string }[];
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, SchemaObj>; parameters: Record<string, Param> };
}

const methods = ["get", "post", "put", "patch", "delete"] as const;

const sessionOnly = new Set([
  "changePassword",
  "beginTotpSetup",
  "disableTotp",
  "confirmTotp",
  "listTokens",
  "createToken",
  "revokeToken",
]);
const permissionTitle: Record<string, string> = {
  authenticated: "любой вошедший",
};

export function ApiDocsPage() {
  return (
    <Guard permission="tokens.own">
      <ApiDocs />
    </Guard>
  );
}

const refName = (ref: string) => ref.split("/").pop() ?? ref;

function resolve(spec: Spec, sc?: SchemaObj): SchemaObj | undefined {
  if (!sc) {
    return undefined;
  }
  if (sc.$ref) {
    return resolve(spec, spec.components.schemas[refName(sc.$ref)]);
  }
  if (sc.allOf) {
    const parts = sc.allOf.map((p) => resolve(spec, p) ?? {});
    return {
      type: "object",
      description: sc.description,
      properties: Object.assign({}, ...parts.map((p) => p.properties ?? {})),
      required: parts.flatMap((p) => p.required ?? []),
    };
  }
  return sc;
}

/** Краткая запись типа: «Alert», «массив Alert», «строка (uuid)», «одно из: a, b». */
function typeText(sc?: SchemaObj): string {
  if (!sc) {
    return "—";
  }
  if (sc.$ref) {
    return refName(sc.$ref);
  }
  if (sc.allOf) {
    return sc.allOf.map(typeText).join(" + ");
  }
  if (sc.enum) {
    return `одно из: ${sc.enum.join(", ")}`;
  }
  const t = Array.isArray(sc.type) ? sc.type.join(" | ") : sc.type;
  if (t === "array") {
    return `массив ${typeText(sc.items)}`;
  }
  const names: Record<string, string> = {
    string: "строка",
    integer: "целое",
    number: "число",
    boolean: "да/нет",
    object: "объект",
  };
  const base = t ? (names[t] ?? t) : "объект";
  const range = sc.minimum !== undefined || sc.maximum !== undefined ? ` ${sc.minimum ?? ""}…${sc.maximum ?? ""}` : "";
  return `${base}${sc.format ? ` (${sc.format})` : ""}${range}`;
}

function SchemaTable({ spec, schema }: { spec: Spec; schema?: SchemaObj }) {
  const sc = resolve(spec, schema);
  if (!sc) {
    return null;
  }
  if (sc.type === "array") {
    return (
      <>
        <p className={s.note}>Массив {typeText(sc.items)}</p>
        <SchemaTable spec={spec} schema={sc.items} />
      </>
    );
  }
  const props = Object.entries(sc.properties ?? {});
  if (props.length === 0) {
    return <p className={s.note}>{sc.description ?? typeText(sc)}</p>;
  }
  return (
    <table className={s.table} aria-label="Поля схемы">
      <thead>
        <tr>
          <th scope="col">Поле</th>
          <th scope="col">Тип</th>
          <th scope="col">Описание</th>
        </tr>
      </thead>
      <tbody>
        {props.map(([name, p]) => (
          <tr key={name}>
            <td data-label="Поле">
              <code>{name}</code>
              {sc.required?.includes(name) && <span className={s.req}> *</span>}
            </td>
            <td data-label="Тип">{typeText(p)}</td>
            <td data-label="Описание">{p.description ?? resolve(spec, p)?.description ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function curl(method: string, path: string, op: Operation, origin: string): string {
  const body = op.requestBody?.content?.["application/json"];
  const lines = [`curl -X ${method.toUpperCase()} "${origin}/api/v1${path}"`, `  -H "Authorization: Bearer $FF_TOKEN"`];
  if (body) {
    lines.push(`  -H "Content-Type: application/json"`, `  -d '{…}'`);
  }
  return lines.join(" \\\n");
}

type OperationProps = { spec: Spec; method: string; path: string; op: Operation };

function OperationView(props: OperationProps) {
  const { op, method, path } = props;
  const [expanded, toggle] = useState(false);
  return (
    <details className={s.op} id={op.operationId} onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        <span className={s.method} data-method={method}>
          {method.toUpperCase()}
        </span>
        <code className={s.path}>{path}</code>
        <span className={s.summary}>{op.summary}</span>
        <ChevronDown size={16} aria-hidden />
      </summary>
      {expanded && <OperationDetails {...props} />}
    </details>
  );
}

function OperationDetails({ spec, method, path, op }: OperationProps) {
  const params = (op.parameters ?? [])
    .map((p) => (p.$ref ? spec.components.parameters[refName(p.$ref)] : p))
    .filter(Boolean) as Param[];
  const body = op.requestBody?.content?.["application/json"]?.schema;
  const ok = Object.entries(op.responses ?? {}).find(([code]) => code.startsWith("2"));
  const okSchema = ok?.[1].content?.["application/json"]?.schema;
  const perm = op["x-permission"] ?? "";
  return (
    <div className={s.opBody}>
      {op.description && <p className={s.description}>{op.description}</p>}
      <p className={s.note}>
        Доступ · <Badge plain>{permissionTitle[perm] ?? perm}</Badge> · операция <code>{op.operationId}</code>
      </p>
      {params.length > 0 && (
        <>
          <h4>Параметры</h4>
          <table className={s.table} aria-label="Параметры запроса">
            <thead>
              <tr>
                <th scope="col">Имя</th>
                <th scope="col">Где</th>
                <th scope="col">Тип</th>
                <th scope="col">Описание</th>
              </tr>
            </thead>
            <tbody>
              {params.map((p) => (
                <tr key={`${p.in}-${p.name}`}>
                  <td data-label="Имя">
                    <code>{p.name}</code>
                    {p.required && <span className={s.req}> *</span>}
                  </td>
                  <td data-label="Где">{p.in === "path" ? "путь" : p.in === "query" ? "запрос" : p.in}</td>
                  <td data-label="Тип">{typeText(p.schema)}</td>
                  <td data-label="Описание">{p.description ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {body && (
        <>
          <h4>Тело запроса — {typeText(body)}</h4>
          <SchemaTable spec={spec} schema={body} />
        </>
      )}
      {ok && (
        <>
          <h4>
            Ответ {ok[0]} — {ok[1].description}
            {okSchema ? ` (${typeText(okSchema)})` : ""}
          </h4>
          {okSchema && <SchemaTable spec={spec} schema={okSchema} />}
        </>
      )}
      {sessionOnly.has(op.operationId) ? (
        <p className={s.note}>
          Только в сеансе браузера.{" "}
          <Link to="/profile" hash={path.startsWith("/me/tokens") ? "tokens" : "security"}>
            Перейти в профиль
          </Link>
        </p>
      ) : (
        <>
          {(body || path.includes("{") || params.some((p) => p.required)) && (
            <p className={s.note}>
              Перед запуском укажите значения обязательных полей, отмеченных звёздочкой, и замените заполнители.
            </p>
          )}
          <Example
            title={`${method.toUpperCase()} ${path} · cURL`}
            text={curl(method, path, op, window.location.origin)}
          />
        </>
      )}
    </div>
  );
}

function ApiDocs() {
  const spec = useQuery({
    queryKey: ["openapi"],
    queryFn: async () => {
      const r = await fetch("/api/v1/openapi.json");
      if (!r.ok) {
        throw new Error(`спецификация: ${r.status}`);
      }
      return (await r.json()) as Spec;
    },
    staleTime: 300_000,
  });
  const [method, selectMethod] = useState("all");
  const [text, setText] = useState("");
  const q = useDebounced(text.trim().toLowerCase(), 150);
  const groups = useMemo(() => {
    const sp = spec.data;
    if (!sp) {
      return [];
    }
    const byTag = new Map<string, { method: string; path: string; op: Operation }[]>();
    for (const [path, item] of Object.entries(sp.paths)) {
      for (const m of methods) {
        const op = item[m];
        if (!op || (method !== "all" && m !== method)) {
          continue;
        }
        const hay =
          `${m} ${path} ${op["x-permission"] ?? ""} ${op.summary ?? ""} ${op.operationId} ${op.description ?? ""}`.toLowerCase();
        if (q && !q.split(/\s+/).every((part) => hay.includes(part))) {
          continue;
        }
        const tag = op.tags?.[0] ?? "other";
        byTag.set(tag, [...(byTag.get(tag) ?? []), { method: m, path, op }]);
      }
    }
    const tags = sp.tags ?? [];
    const other = [...byTag.keys()]
      .filter((name) => !tags.some((t) => t.name === name))
      .map((name) => ({ name, description: name === "other" ? "Прочие операции" : name }));
    return [...tags, ...other].map((t) => ({ tag: t, ops: byTag.get(t.name) ?? [] })).filter((g) => g.ops.length > 0);
  }, [spec.data, q, method]);
  const count = groups.reduce((n, g) => n + g.ops.length, 0);
  const filtered = !!text || method !== "all";
  const reset = () => {
    setText("");
    selectMethod("all");
  };

  return (
    <div className={s.page}>
      <QuickStart />
      <Section
        title="Операции"
        actions={
          spec.data && (
            <span className={s.note} role="status">
              Версия {spec.data.info.version} · найдено {count}
            </span>
          )
        }
      >
        <div className={s.filters}>
          <TextField label="Найти операцию" placeholder="Путь, название или право" value={text} onChange={setText} />
          <Select
            label="Метод"
            value={method}
            onChange={selectMethod}
            options={[{ id: "all", label: "Все методы" }, ...methods.map((id) => ({ id, label: id.toUpperCase() }))]}
          />
          <Button isDisabled={!filtered} onPress={reset}>
            Сбросить
          </Button>
        </div>
        {spec.isPending ? (
          <Skeleton height={200} />
        ) : spec.error ? (
          <div className="notice notice-error" role="alert">
            Не удалось загрузить спецификацию.{" "}
            <Button size="sm" onPress={() => void spec.refetch()}>
              Повторить
            </Button>
          </div>
        ) : count === 0 ? (
          <p className={s.empty}>Совпадений нет. Измените запрос или сбросьте фильтры.</p>
        ) : (
          groups.map((g) => (
            <section key={g.tag.name} className={s.group} aria-label={g.tag.description ?? g.tag.name}>
              <h3>{g.tag.description ?? g.tag.name}</h3>
              {g.ops.map((o) => (
                <OperationView
                  key={`${o.method} ${o.path}`}
                  spec={spec.data as Spec}
                  method={o.method}
                  path={o.path}
                  op={o.op}
                />
              ))}
            </section>
          ))
        )}
      </Section>
    </div>
  );
}
