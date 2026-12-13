package operations

// WorkStartSQL и WorkEndSQL приводят период дорожных работ w к московским
// календарным датам. Верхняя граница [начало, конец) в полночь уже не
// входит в перекрытие. Для незакрытых работ оставляем окончание пустым.
const WorkStartSQL = `CASE WHEN w.period IS NOT NULL THEN
 (lower(w.period) AT TIME ZONE 'Europe/Moscow')::date
 ELSE coalesce(w.actual_start, w.planned_start) END`

const WorkEndSQL = `CASE WHEN w.period IS NOT NULL THEN
 ((upper(w.period) - CASE WHEN upper_inc(w.period) THEN interval '0' ELSE interval '1 microsecond' END)
 AT TIME ZONE 'Europe/Moscow')::date
 WHEN coalesce(w.actual_end, w.planned_end) < coalesce(w.actual_start, w.planned_start) THEN NULL
 ELSE coalesce(w.actual_end, w.planned_end) END`
