package app

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"io"
	"math"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"freightflow/internal/identity"
	"freightflow/internal/platform/problem"
	"freightflow/internal/report"
	"freightflow/internal/territory"
)

type criteria struct {
	Level                                string
	Norm, Demand, Gap, Access, Stability int
}

func (c criteria) valid() bool {
	w := []int{c.Demand, c.Gap, c.Access, c.Stability}
	return (c.Level == "okrug" || c.Level == "district") && c.Norm > 0 && c.Norm <= 100000 && slices.Min(w) >= 0 && slices.Max(w) <= 10 && slices.Max(w) > 0
}

type candidate struct {
	ID                                     uuid.UUID
	Name                                   string
	People, Year                           *int
	Floor                                  *float64
	Area                                   float64
	Services, Works, Warehouses, Estimated int
	Shortage, Score                        *float64
}

func inputAreas(areas []territory.Row) []candidate {
	rows := make([]candidate, 0, len(areas))
	for _, a := range areas {
		var floor *float64
		if a.Warehouses == 0 {
			floor = new(float64)
		} else if a.EstimatedWarehouses == a.Warehouses {
			floor = a.WarehouseFloorM2
		}
		rows = append(rows, candidate{ID: a.ID, Name: a.Name, People: a.Population, Year: a.PopulationYear, Floor: floor, Area: a.AreaKm2, Services: a.Poi, Works: a.WorksActive, Warehouses: a.Warehouses, Estimated: a.EstimatedWarehouses})
	}
	return rows
}

// Сопоставляем территории одного уровня. Если показатель одинаков у всех,
// он даёт каждой территории половину своего веса.
func rankAreas(rows []candidate, c criteria) {
	values := make([][4]float64, len(rows))
	lo, hi := [4]float64{}, [4]float64{}
	have := false
	for i := range rows {
		r := &rows[i]
		r.Shortage = nil
		r.Score = nil
		if r.People != nil && *r.People > 0 && r.Floor != nil {
			d := math.Max(0, float64(*r.People)*float64(c.Norm)/1000-*r.Floor)
			r.Shortage = &d
		}
		if (c.Demand > 0 && r.People == nil) || (c.Gap > 0 && r.Shortage == nil) || (c.Access > 0 && r.Area <= 0) {
			continue
		}
		v := &values[i]
		if r.People != nil {
			v[0] = float64(*r.People)
		}
		if r.Shortage != nil {
			v[1] = *r.Shortage
		}
		if r.Area > 0 {
			v[2] = float64(r.Services) / r.Area
		}
		v[3] = -float64(r.Works)
		if !have {
			lo = *v
			hi = *v
			have = true
		}
		for j, x := range v {
			lo[j] = min(lo[j], x)
			hi[j] = max(hi[j], x)
		}
		r.Score = new(float64)
	}
	for i, r := range rows {
		if r.Score == nil {
			continue
		}
		for j, w := range []int{c.Demand, c.Gap, c.Access, c.Stability} {
			f := 0.5
			if hi[j] > lo[j] {
				f = (values[i][j] - lo[j]) / (hi[j] - lo[j])
			}
			*r.Score += float64(w) * f
		}
		*r.Score = math.Round(1000*(*r.Score)/float64(c.Demand+c.Gap+c.Access+c.Stability)) / 10
	}
	slices.SortFunc(rows, func(a, b candidate) int {
		if a.Score == nil && b.Score != nil {
			return 1
		}
		if b.Score == nil && a.Score != nil {
			return -1
		}
		if a.Score != nil && *a.Score != *b.Score {
			return cmp.Compare(*b.Score, *a.Score)
		}
		return cmp.Compare(a.Name, b.Name)
	})
}

type study struct {
	Method int
	AsOf   time.Time
	Config criteria
	Rows   []candidate
}
type edition struct {
	ID      uuid.UUID
	Title   string
	Created time.Time
	Key     *uuid.UUID
	Until   *time.Time
}

func (s *personal) studies(w http.ResponseWriter, r *http.Request, uid uuid.UUID, p identity.Principal) error {
	ctx := r.Context()
	w.Header().Set("Content-Type", "application/json")
	send := json.NewEncoder(w).Encode
	if r.Method == "GET" {
		rows, err := s.pool.Query(ctx, `SELECT id,title,created_at,case when expires_at>now() then share_id end,expires_at FROM core.study WHERE owner_id=$1 ORDER BY created_at DESC`, uid)
		if err != nil {
			return err
		}
		list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[edition])
		if err != nil {
			return err
		}
		return send(map[string]any{"items": list, "export": p.Has(identity.PermExportsCreate), "publish": p.Has(identity.PermReportsCreate) && p.Has(identity.PermExportsCreate)})
	}
	var req struct {
		Action, Title string
		ID            uuid.UUID
		Config        criteria
		Days          int
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	dec.DisallowUnknownFields()
	if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF {
		return problem.BadRequest
	}
	switch req.Action {
	case "share", "revoke", "remove":
		query := "DELETE FROM core.study WHERE id=$1 AND owner_id=$2"
		args := []any{req.ID, uid}
		switch req.Action {
		case "share":
			if !p.Has(identity.PermReportsCreate) || !p.Has(identity.PermExportsCreate) {
				return problem.Forbidden
			}
			if req.Days != 1 && req.Days != 7 && req.Days != 30 {
				return problem.BadRequest
			}
			query = "UPDATE core.study SET share_id=gen_random_uuid(),expires_at=now()+$3*interval '24 hours' WHERE id=$1 AND owner_id=$2"
			args = append(args, req.Days)
		case "revoke":
			query = "UPDATE core.study SET share_id=null,expires_at=null WHERE id=$1 AND owner_id=$2"
		}
		result, err := s.pool.Exec(ctx, query, args...)
		if err != nil {
			return err
		}
		if result.RowsAffected() == 0 {
			return problem.NotFound
		}
		_ = s.ids.Audit(ctx, &p, identity.AuditEntry{Action: "study." + req.Action, EntityType: "study", EntityID: req.ID.String(), Details: map[string]any{"days": req.Days, "owner": uid}}, identity.RequestMeta{})
		return send(true)
	case "open", "excel", "print", "run", "save":
	default:
		return problem.BadRequest
	}
	var snapshot study
	var title string
	if req.ID != uuid.Nil {
		err := s.pool.QueryRow(ctx, "SELECT title,snapshot FROM core.study WHERE owner_id=$1 AND id=$2", uid, req.ID).Scan(&title, &snapshot)
		if errors.Is(err, pgx.ErrNoRows) {
			return problem.NotFound
		}
		if err != nil {
			return err
		}
		switch req.Action {
		case "open":
			return send(snapshot)
		case "excel", "print":
			if !p.Has(identity.PermExportsCreate) {
				return problem.Forbidden
			}
			if req.Action == "print" {
				var html bytes.Buffer
				if err := renderEdition(&html, r, title, snapshot, true); err != nil {
					return err
				}
				pdf, err := report.StudyPDF(ctx, s.pdfCDP, html.Bytes())
				if err != nil {
					return problem.Unavailable.WithDetail("Не удалось создать PDF. Повторите через минуту или скачайте Excel.")
				}
				w.Header().Set("Content-Type", "application/pdf")
				w.Header().Set("Content-Disposition", "attachment; filename=FreightFlow-study.pdf")
				_, err = w.Write(pdf)
				return err
			}
			return exportStudy(w, title, snapshot)
		}
		if req.Config.Level != snapshot.Config.Level {
			return problem.BadRequest
		}
	} else if req.Action != "run" && req.Action != "save" {
		return problem.BadRequest
	}
	if !req.Config.valid() {
		return problem.BadRequest
	}
	if req.ID == uuid.Nil {
		areas, err := s.areas.List(ctx, req.Config.Level)
		if err != nil {
			return err
		}
		if len(areas) == 0 {
			return problem.NotFound
		}
		snapshot = study{Method: 1, AsOf: time.Now(), Rows: inputAreas(areas)}
	}
	if snapshot.Method != 1 {
		return problem.Conflict
	}
	snapshot.Config = req.Config
	rankAreas(snapshot.Rows, req.Config)
	if req.Action == "run" {
		return send(snapshot)
	}
	title = strings.TrimSpace(req.Title)
	if title == "" || utf8.RuneCountInString(title) > 100 {
		return problem.BadRequest
	}
	var id uuid.UUID
	err := s.pool.QueryRow(ctx, `INSERT INTO core.study(owner_id,title,snapshot) SELECT $1,$2,$3 WHERE (SELECT count(*) FROM core.study WHERE owner_id=$1)<100 RETURNING id`, uid, title, snapshot).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return problem.Conflict.WithDetail("В библиотеке уже 100 расчётов. Удалите ненужные и повторите.")
	}
	if err != nil {
		return err
	}
	return send(id)
}

func (s *personal) publicStudy(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	id, err := uuid.Parse(r.PathValue("key"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	var title string
	var data study
	var owner uuid.UUID
	err = s.pool.QueryRow(r.Context(), "SELECT title,snapshot,owner_id FROM core.study WHERE share_id=$1 AND expires_at>now()", id).Scan(&title, &data, &owner)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	p, err := s.ids.Principal(r.Context(), owner)
	if err != nil || p.ReadOnly || !p.Has(identity.PermAnalyticsView) || !p.Has(identity.PermMapView) || !p.Has(identity.PermReportsCreate) || !p.Has(identity.PermExportsCreate) {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_ = renderEdition(w, r, title, data, false)
}

func studyDescription(s study) string {
	c := s.Config
	return fmt.Sprintf("%s · %s МСК · Метод %d · Ориентир %d м² на 1 000 жителей. Веса — население %d, дефицит %d, плотность точек обслуживания %d, минимум работ %d.", map[string]string{"district": "Районы", "okrug": "Округа"}[c.Level], s.AsOf.In(time.FixedZone("MSK", 10800)).Format("02.01.2006 15:04"), s.Method, c.Norm, c.Demand, c.Gap, c.Access, c.Stability)
}

const studySource = "Реестр FreightFlow · © OpenStreetMap contributors (ODbL) · Открытые данные Москвы. Балл от 0 до 100 показывает относительный приоритет проверки территории. Пропуски не заменяются нулём."

func exportStudy(w http.ResponseWriter, title string, s study) error {
	sheet := report.Sheet{Name: "Приоритет", Columns: []string{"Территория", "Балл", "Дефицит, м²", "Жители", "Год", "Площадь складов, м²", "Площадь, км²", "Точки обслуживания", "Активные работы", "Складов", "С оценкой"}}
	for _, r := range s.Rows {
		row := []any{r.Name, nil, nil, nil, nil, nil, r.Area, r.Services, r.Works, r.Warehouses, r.Estimated}
		if r.Score != nil {
			row[1] = *r.Score
		}
		if r.Shortage != nil {
			row[2] = *r.Shortage
		}
		if r.People != nil {
			row[3] = *r.People
		}
		if r.Year != nil {
			row[4] = *r.Year
		}
		if r.Floor != nil {
			row[5] = *r.Floor
		}
		sheet.Rows = append(sheet.Rows, row)
	}
	b, err := report.StudyWorkbook(title, sheet, studyDescription(s), studySource)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", "attachment; filename=FreightFlow-study.xlsx")
	_, err = w.Write(b)
	return err
}

var studyHTML = template.Must(template.New("study").Funcs(template.FuncMap{
	"meters": func(n *float64) string { return fmt.Sprintf("%.0f", *n) },
}).Parse(studyDocument))

func renderEdition(w io.Writer, r *http.Request, title string, s study, printMode bool) error {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if printMode || len(q) > 256 {
		q = ""
	}
	rows := slices.DeleteFunc(s.Rows, func(c candidate) bool { return !strings.Contains(strings.ToLower(c.Name), strings.ToLower(q)) })
	byName := !printMode && r.URL.Query().Get("order") == "name"
	if byName {
		slices.SortFunc(rows, func(a, b candidate) int { return cmp.Compare(a.Name, b.Name) })
	}
	return studyHTML.Execute(w, struct {
		Title, Description, Source, Query string
		Print, Name                       bool
		Rows                              []candidate
	}{title, studyDescription(s), studySource, q, printMode, byName, rows})
}
