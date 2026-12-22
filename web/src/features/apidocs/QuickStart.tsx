import { Link } from "@tanstack/react-router";
import { ChevronDown, Gauge, Radio, Webhook } from "lucide-react";
import { can, useMe } from "@/shared/auth";
import { PageHeader, Section } from "@/shared/ui";
import { CopyValue } from "@/shared/ui/CopyValue";
import { Tabs } from "@/shared/ui/navigation";
import { Panorama } from "@/shared/ui/Scene";
import s from "./apidocs.module.css";

const verifyPython = `import hashlib, hmac, time

def verify(secret: str, timestamp: str, body: bytes, signature: str) -> bool:
    if not (timestamp and timestamp.isascii() and timestamp.isdigit() and len(timestamp) <= 12):
        return False
    if not signature or not signature.isascii() or abs(time.time() - int(timestamp)) > 300:
        return False
    mac = hmac.new(secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256)
    return hmac.compare_digest("sha256=" + mac.hexdigest(), signature)`;

const verifyNode = `import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(secret, timestamp, body, signature) {
  if (typeof timestamp !== "string" || !/^[0-9]{1,12}$/.test(timestamp)) return false;
  if (typeof signature !== "string" || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const mac = createHmac("sha256", secret).update(timestamp + ".").update(body).digest("hex");
  const expected = Buffer.from("sha256=" + mac);
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}`;

const webhookSample = `POST https://example.com/freightflow
Content-Type: application/json
X-FreightFlow-Event: alert.created
X-FreightFlow-Delivery: 01a1…
X-FreightFlow-Timestamp: 1793725200
X-FreightFlow-Signature: sha256=5d1c…

{
  "id": "01a1…",
  "event": "alert.created",
  "sentAt": "2026-11-03T17:00:00Z",
  "data": {
    "event": "alert.created",
    "link": "https://example.com/alerts?alert=01a1…",
    "alert": {"id": "…", "title": "Аварийная работа", "severity": "critical", "kind": "roadworks"}
  }
}`;

export function Example({ text, title }: { text: string; title: string }) {
  return (
    <div className={s.example}>
      <div className={s.caption}>
        <strong>{title}</strong>
        <CopyValue value={text} label={`Скопировать · ${title}`} />
      </div>
      <pre className={s.code}>
        <code>{text}</code>
      </pre>
    </div>
  );
}

export function QuickStart() {
  const me = useMe();
  const base = window.location.origin + "/api/v1";
  return (
    <>
      <PageHeader
        title="API"
        illustration="api"
        actions={
          <>
            <a className="btn btn-sm" href="/api/v1/openapi.json">
              OpenAPI 3 · JSON
            </a>
            <Link to="/profile" hash="tokens" className="btn btn-sm">
              Токены API
            </Link>
          </>
        }
      />
      <Section title="Первый запрос">
        <p>
          Выпустите{" "}
          <Link to="/profile" hash="tokens">
            токен
          </Link>{" "}
          с правом <code>map.view</code> и сохраните его в переменной окружения <code>FF_TOKEN</code>. Значение
          показывается один раз.
        </p>
        <Example
          title="До 10 складов · cURL"
          text={`curl -H "Authorization: Bearer $FF_TOKEN" "${base}/facilities?type=warehouse&limit=10"`}
        />
        <div className={s.topics}>
          <details className={s.topic}>
            <summary>
              <Gauge size={17} aria-hidden />
              Доступ, лимиты и ошибки
              <ChevronDown size={16} aria-hidden />
            </summary>
            <dl className={s.facts}>
              <dt>Адрес</dt>
              <dd>
                <code>{base}</code>
              </dd>
              <dt>Доступ</dt>
              <dd>
                Выберите права и срок действия в профиле. Действуют только права, которые есть и у владельца, и у
                токена. Передавайте <code>Authorization: Bearer &lt;токен&gt;</code>.
              </dd>
              <dt>Токен</dt>
              <dd>До 300 запросов подряд, затем 5 в секунду.</dd>
              <dt>Маршрутизация</dt>
              <dd>
                До 60 единиц на пользователя, затем 1 в секунду. Маршрут расходует 1 единицу, изохрона — 2, матрица — 1
                плюс 1 за каждые полные 100 пар.
              </dd>
              <dt>Ошибки</dt>
              <dd>
                При ответе 429 повторите запрос позже. В <code>application/problem+json</code> смотрите{" "}
                <code>status</code>, <code>title</code>, <code>detail</code> и ошибки полей в <code>errors</code>.
              </dd>
            </dl>
          </details>
          <details className={s.topic}>
            <summary>
              <Radio size={17} aria-hidden />
              Поток событий
              <ChevronDown size={16} aria-hidden />
            </summary>
            <p>
              Через Server-Sent Events приходят алерты, уведомления, публикации данных и ход расчётов. Для
              восстановления потока передайте последний полученный идентификатор в заголовке <code>Last-Event-ID</code>.
              Из журнала возвращается до 500 событий с учётом прав.
            </p>
            <Example title="Подписка · cURL" text={`curl -N -H "Authorization: Bearer $FF_TOKEN" "${base}/events"`} />
          </details>
          <details className={s.topic}>
            <summary>
              <Webhook size={17} aria-hidden />
              Вебхуки
              <ChevronDown size={16} aria-hidden />
            </summary>
            <p>
              {can(me.data, "alerts.own") ? (
                <>
                  Укажите внешний адрес HTTPS в{" "}
                  <Link to="/profile" hash="webhooks">
                    профиле
                  </Link>
                  . Там же доступен журнал доставок.
                </>
              ) : (
                <>
                  Для настройки требуется право <code>alerts.own</code>.
                </>
              )}{" "}
              Сохраните секрет при создании. В правиле алерта включите канал «Вебхук».
            </p>
            <p>
              Каждый новый алерт отправляется запросом POST с JSON. Пробное событие — <code>ping</code>. Ответ 2xx
              подтверждает доставку. Ошибка 4xx завершает её, кроме 408 и 429. При временном сбое предусмотрено до 8
              попыток с растущей паузой.
            </p>
            <p>
              Для проверки <code>X-FreightFlow-Signature</code> используйте HMAC-SHA256. Передайте метку{" "}
              <code>X-FreightFlow-Timestamp</code> в секундах Unix, точку и исходные байты тела до разбора JSON. В
              примерах допустимое расхождение времени составляет 5 минут.
            </p>
            <Tabs
              label="Примеры вебхука"
              items={[
                {
                  id: "event",
                  title: "POST",
                  content: (
                    <>
                      <Panorama compact kind="post" />
                      <Example title="Пример доставки" text={webhookSample} />
                    </>
                  ),
                },
                {
                  id: "python",
                  title: "Python",
                  content: (
                    <>
                      <Panorama compact kind="python" />
                      <Example title="Проверка подписи · Python" text={verifyPython} />
                    </>
                  ),
                },
                {
                  id: "node",
                  title: "Node.js",
                  content: (
                    <>
                      <Panorama compact kind="node" />
                      <Example title="Проверка подписи · Node.js" text={verifyNode} />
                    </>
                  ),
                },
              ]}
            />
          </details>
        </div>
      </Section>
    </>
  );
}
