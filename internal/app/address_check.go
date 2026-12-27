package app

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"

	"freightflow/internal/platform/problem"
	"freightflow/internal/search"
)

const maxAddressRows = 100

var addressJobs = make(chan struct{}, 2)

type checkedAddress struct {
	Row       int                `json:"row"`
	Input     string             `json:"input"`
	Status    string             `json:"status"`
	Duplicate int                `json:"duplicate,omitempty"`
	Options   []search.Candidate `json:"options,omitempty"`
}

func readAddresses(r io.Reader, column string, header bool) ([]checkedAddress, error) {
	col, err := excelize.ColumnNameToNumber(column)
	if err != nil || col < 1 || col > 16384 {
		return nil, errors.New("укажите букву столбца Excel, например A или B")
	}
	f, err := excelize.OpenReader(r, excelize.Options{UnzipSizeLimit: 12 << 20, UnzipXMLSizeLimit: 2 << 20, RawCellValue: true})
	if err != nil {
		return nil, errors.New("не удалось открыть XLSX. Проверьте формат, размер файла и отсутствие пароля")
	}
	defer f.Close()
	rows, err := f.Rows(f.GetSheetName(0))
	if err != nil {
		return nil, errors.New("не удалось открыть первый лист")
	}
	defer rows.Close()
	var out []checkedAddress
	used := false
	for n := 1; rows.Next(); n++ {
		if header && n == 1 {
			continue
		}
		if len(out) == maxAddressRows {
			return nil, errors.New("на первом листе больше 100 строк данных. Разделите таблицу на части")
		}
		values, err := rows.Columns()
		if err != nil {
			return nil, errors.New("не удалось прочитать строку Excel")
		}
		var input string
		if len(values) >= col {
			input = strings.TrimSpace(values[col-1])
		}
		if input != "" {
			used = true
		}
		if utf8.RuneCountInString(input) > 240 {
			return nil, errors.New("адрес длиннее 240 символов. Проверьте выбранный столбец")
		}
		out = append(out, checkedAddress{Row: n, Input: input})
	}
	if rows.Error() != nil {
		return nil, errors.New("не удалось прочитать лист полностью")
	}
	if !used {
		return nil, errors.New("нет адресов. Проверьте столбец и строку заголовка")
	}
	return out, nil
}

func (s *personal) checkAddresses(w http.ResponseWriter, r *http.Request) {
	select {
	case addressJobs <- struct{}{}:
		defer func() { <-addressJobs }()
	default:
		problem.Write(w, r, problem.New(429, "busy", "Уже проверяются другие файлы. Повторите через минуту"))
		return
	}
	const limit = 3 << 20
	if r.ContentLength > limit {
		problem.Write(w, r, problem.New(413, "too_large", "Выберите файл до 3 МБ"))
		return
	}
	rows, err := readAddresses(http.MaxBytesReader(w, r.Body, limit), r.URL.Query().Get("column"), r.URL.Query().Get("header") == "1")
	if err != nil {
		problem.Write(w, r, problem.New(422, "invalid_workbook", "Проверка прервана — "+err.Error()))
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	service := search.New(s.pool, nil)
	seen := map[string]checkedAddress{}
	for i := range rows {
		row := &rows[i]
		key := search.AddressKey(row.Input)
		if row.Input == "" {
			row.Status = "empty"
			continue
		}
		if duplicate, ok := seen[key]; ok {
			row.Options = duplicate.Options
			row.Status = duplicate.Status
			row.Duplicate = duplicate.Row
			continue
		}
		if len(strings.Fields(key)) < 2 || strings.IndexFunc(key, unicode.IsDigit) < 0 || strings.IndexFunc(key, unicode.IsLetter) < 0 {
			row.Status = "incomplete"
			continue
		}
		hits, exact, err := service.AddressMatches(ctx, key)
		if err != nil {
			problem.Write(w, r, problem.New(503, "unavailable", "Не удалось проверить все адреса. Повторите позже или уменьшите файл"))
			return
		}
		row.Options = hits
		switch {
		case exact:
			row.Status = "match"
		case len(hits) > 0:
			row.Status = "review"
		default:
			row.Status = "missing"
		}
		seen[key] = *row
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(rows)
}
