package app

const studyDocument = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{{.Title}} · FreightFlow</title>
<style>
:root{color-scheme:light dark;--ink:#574ed3;--line:#dfe2ee;--bg:#f7f8fc;--panel:white}
@media(prefers-color-scheme:dark){:root{--ink:#bbb7ff;--line:#424254;--bg:#181821;--panel:#222331}}
body{margin:auto;padding:3vw;max-width:1080px;background:var(--bg);font:16px/1.5 system-ui;overflow-wrap:anywhere}
header,strong{color:var(--ink);font-weight:650}h1{line-height:1.15;font-size:clamp(22px,4vw,36px)}section{background:var(--panel);border:1px solid var(--line);border-radius:14px;overflow:auto}
form{display:flex;flex-wrap:wrap;margin:20px 0;gap:8px}input,select,button{padding:10px;font:inherit;border:1px solid var(--line);border-radius:8px;max-width:100%;box-sizing:border-box}button{background:#534cd0;color:white;cursor:pointer}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:right;border-bottom:1px solid var(--line);padding:10px}th:first-child,td:first-child{text-align:left}th{font-size:.875em}
@media(max-width:620px){thead{display:none}tr{display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid var(--line);padding:8px}td{border:0;padding:4px;text-align:left}td:first-child{grid-column:1/-1;font-weight:bold}td[data-label]:before{display:block;content:attr(data-label);font-size:.8em}}
@media print{body{padding:0;background:white;color:black;font-size:10pt}section{overflow:visible;background:white}form,.hint{display:none}tr{break-inside:avoid}header,strong{color:#4239a9}}
</style></head>
<body><header>FreightFlow / Исследования</header><h1>{{.Title}}</h1><p>{{.Description}}</p>
<p>{{.Source}}</p>
{{if .Print}}<p class="hint">В меню браузера выберите «Печать» и «Сохранить как PDF».</p>{{else}}
<form method="get"><input type="search" aria-label="Территория" name="q" value="{{.Query}}" placeholder="Найти территорию"><select name="order" aria-label="Порядок"><option value="score">По приоритету</option><option value="name" {{if .Name}}selected{{end}}>По названию</option></select><button>Показать</button></form>{{end}}
<section><table><thead><tr><th>Территория</th><th>Балл</th><th>Дефицит, м²</th><th>Жители</th><th>Работы</th></tr></thead><tbody>
{{range .Rows}}<tr><td>{{.Name}}</td><td data-label="Балл"><strong>{{if .Score}}{{.Score}}{{else}}—{{end}}</strong></td><td data-label="Дефицит, м²">{{if .Shortage}}{{meters .Shortage}}{{else}}—{{end}}</td><td data-label="Жители">{{if .People}}{{.People}}{{else}}—{{end}}</td><td data-label="Работы">{{.Works}}</td></tr>{{else}}<tr><td colspan="5">Не найдено</td></tr>{{end}}
</tbody></table></section></body></html>`
