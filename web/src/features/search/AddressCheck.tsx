import { Link } from "@tanstack/react-router";
import { Download, FileSpreadsheet, MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, Checkbox, Section, Select, TextField, tableClass } from "@/shared/ui";
import s from "./address.module.css";

const states = {
  match: "Совпадение",
  review: "Уточнить",
  missing: "Не найден",
  incomplete: "Неполный адрес",
  empty: "Пустая ячейка",
};
type Row = {
  row: number;
  input: string;
  duplicate?: number;
  status: keyof typeof states;
  options?: { title: string; lon: number; lat: number }[];
};
type Choices = Record<number, string>;

function pick(r: Row, choices: Choices) {
  return r.options?.[r.status === "match" ? 0 : Number(choices[r.row] ?? -1)];
}

function exportRows(rows: Row[], choices: Choices) {
  const cells = (values: string[]) =>
    values.map((v) => '"' + (/^[=+@\-\t\r\n]/.test(v) ? "'" : "") + v.replaceAll('"', '""') + '"').join(";");
  const lines = [cells(["Строка", "Исходный адрес", "Итог", "Повтор строки", "Адрес в реестре", "Долгота", "Широта"])];
  for (const row of rows) {
    const selected = pick(row, choices);
    lines.push(
      cells([
        String(row.row),
        row.input,
        selected && row.status === "review" ? "Выбран вручную" : states[row.status],
        String(row.duplicate ?? ""),
        selected?.title ?? "",
        String(selected?.lon ?? ""),
        String(selected?.lat ?? ""),
      ]),
    );
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = "Адреса.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function AddressCheck() {
  const [file, setFile] = useState<File>();
  const [column, setColumn] = useState("A");
  const [header, setHeader] = useState(true);
  const [rows, setRows] = useState<Row[]>([]);
  const [choices, choose] = useState<Choices>({});
  const [mode, filter] = useState("all");
  const [error, setError] = useState("");
  const [pending, busy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function reset() {
    request.current?.abort();
    request.current = null;
    busy(false);
    setRows([]);
    choose({});
    filter("all");
    setError("");
  }
  async function run() {
    if (!file) return;
    reset();
    if (!file.name.toLowerCase().endsWith(".xlsx") || file.size > 3 * 1024 * 1024) {
      setError("Выберите XLSX до 3 МБ.");
      return;
    }
    if (!/^[A-Z]{1,3}$/.test(column)) {
      setError("Введите букву столбца латиницей.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    busy(true);
    try {
      const res = await fetch("/api/address-check?column=" + column + "&header=" + Number(header), {
        method: "POST",
        headers: { "X-FreightFlow-Action": "personal" },
        signal: controller.signal,
        body: file,
      });
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (res.ok && Array.isArray(data)) setRows(data);
      else setError(data.title ?? "Ошибка проверки файла.");
    } catch {
      if (!controller.signal.aborted) setError("Проверка не завершена. Повторите попытку.");
    } finally {
      if (request.current === controller) busy(false);
    }
  }
  const unresolved = rows.filter((r) => !pick(r, choices));
  const duplicates = rows.filter((r) => r.duplicate);
  const shown = mode === "all" ? rows : mode === "duplicates" ? duplicates : unresolved;
  return (
    <Section title="Проверка адресов из Excel">
      <p className={s.note}>
        Первый лист XLSX, до 100 строк данных и 3 МБ. Укажите столбец с адресами Москвы, включая дом, корпус и строение.
        На сервер отправляется весь файл. Оставьте в нём только нужные данные.
      </p>
      <div className={s.inputs}>
        <label className="field">
          <span className="label">Файл Excel</span>
          <span className={s.picker}>
            <span>Выбрать файл</span>
            <span>{file?.name ?? "Нет файла"}</span>
          </span>
          <input
            aria-label="Файл Excel"
            type="file"
            accept=".xlsx"
            className="visually-hidden"
            onChange={(e) => {
              reset();
              setFile(e.currentTarget.files?.[0]);
            }}
          />
        </label>
        <TextField
          label="Столбец"
          value={column}
          maxLength={3}
          onChange={(v) => {
            reset();
            setColumn(v.toUpperCase());
          }}
        />
        <Checkbox
          isSelected={header}
          onChange={(v) => {
            reset();
            setHeader(v);
          }}
        >
          В первой строке заголовок
        </Checkbox>
        {pending ? (
          <Button onPress={reset}>Остановить</Button>
        ) : (
          <Button variant="primary" isDisabled={!file} onPress={() => void run()}>
            <FileSpreadsheet size={16} />
            Проверить адреса
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      {pending && <p role="status">Проверяем адреса по реестру Москвы…</p>}
      {rows.length > 0 && (
        <>
          <div className={s.results}>
            <Select
              label="Показать"
              value={mode}
              onChange={filter}
              options={[
                { id: "all", label: "Все строки · " + rows.length },
                { id: "review", label: "Без координат · " + unresolved.length },
                { id: "duplicates", label: "Повторы · " + duplicates.length },
              ]}
            />
            <span role="status">
              С координатами · {rows.length - unresolved.length} из {rows.length}
            </span>
            <Button onPress={() => exportRows(rows, choices)}>
              <Download size={16} />
              Скачать всё в CSV
            </Button>
          </div>
          <p className={s.note}>
            Поиск по адресному реестру Москвы. Проверьте неоднозначные варианты вручную. В выгрузку попадут координаты
            только для точных совпадений и выбранных адресов.
          </p>
          {shown.length === 0 ? (
            <p>Нет строк по выбранному фильтру.</p>
          ) : (
            <table className={tableClass} data-cards="" aria-label="Результаты проверки адресов">
              <thead>
                <tr>
                  <th>Строка</th>
                  <th>Адрес в файле</th>
                  <th>Результат</th>
                  <th>В реестре</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const hit = pick(r, choices);
                  const point = hit ? hit.lon + "," + hit.lat : "";
                  return (
                    <tr key={r.row}>
                      <td data-label="Строка">{r.row}</td>
                      <td data-label="Адрес в файле">{r.input || "—"}</td>
                      <td data-label="Результат">
                        <Badge tone={hit ? "ok" : "warn"}>
                          {r.status === "review" && hit ? "Выбран вручную" : states[r.status]}
                        </Badge>
                        {r.duplicate && <div>Повтор строки {r.duplicate}</div>}
                      </td>
                      <td data-label="В реестре">
                        {r.status === "review" && (
                          <Select
                            label={"Вариант для строки " + r.row}
                            value={choices[r.row] ?? "-1"}
                            onChange={(value) => choose({ ...choices, [r.row]: value })}
                            options={[
                              { id: "-1", label: "Оставить без координат" },
                              ...(r.options ?? []).map((o, i) => ({ id: String(i), label: o.title })),
                            ]}
                          />
                        )}
                        {hit ? (
                          <Link
                            className={s.point}
                            to="/map"
                            target="_blank"
                            rel="noopener"
                            search={{ c: point, pin: point, z: 17, pt: hit.title.slice(0, 200) }}
                          >
                            <MapPin size={14} />
                            {hit.title}
                          </Link>
                        ) : r.status === "review" ? (
                          ""
                        ) : r.input ? (
                          <Link target="_blank" rel="noopener" to="/search" search={{ q: r.input }}>
                            Найти вручную
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </Section>
  );
}
