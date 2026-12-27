package search

import (
	"context"
	"regexp"
	"strings"
	"unicode"

	"github.com/jackc/pgx/v5"
)

type Candidate struct {
	Title string  `json:"title"`
	Lon   float64 `json:"lon"`
	Lat   float64 `json:"lat"`
}

var shortNumber = regexp.MustCompile(`(^|[ ,])(ул|д|стр|корп|г)\.([а-я0-9])`)

func AddressKey(text string) string {
	text = shortNumber.ReplaceAllString(strings.ToLower(text), "${1}${2}. ${3}")
	words := expandAbbreviations(tokens(text))
	if len(words) > 1 && (words[0] == "город" || words[0] == "г") && words[1] == "москва" {
		words = words[1:]
	}
	if len(words) > 0 && words[0] == "москва" {
		words = words[1:]
	}
	for i, w := range words {
		switch w {
		case "д":
			words[i] = "дом"
		case "стр":
			words[i] = "строение"
		case "корп":
			words[i] = "корпус"
		}
	}
	if len(words) > 1 && words[0] == "улица" {
		for i, w := range words[1:] {
			if w == "дом" || w == "владение" || strings.IndexFunc(w, unicode.IsDigit) == 0 {
				if i > 0 {
					copy(words[:i], words[1:i+1])
					words[i] = "улица"
				}
				break
			}
		}
	}
	return strings.Join(words, " ")
}

// AddressMatches не подставляет центр улицы вместо дома. Для подтверждения нужна
// единственная запись с тем же адресом, включая номер, корпус и строение.
func (s *Service) AddressMatches(ctx context.Context, key string) ([]Candidate, bool, error) {
	rows, err := s.pool.Query(ctx, `SELECT title, ST_X(point),ST_Y(point) FROM search.document
 WHERE kind='address' AND owner_id IS NULL AND role_code IS NULL AND point IS NOT NULL
 AND tsv @@ plainto_tsquery('search.ru',$1) ORDER BY title,ref LIMIT 32`, key)
	if err != nil {
		return nil, false, err
	}
	hits, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Candidate])
	if err != nil {
		return nil, false, err
	}
	var matches []Candidate
	for _, h := range hits {
		if AddressKey(h.Title) == key {
			matches = append(matches, h)
		}
	}
	if len(matches) == 1 && len(hits) < 32 && strings.Contains(key, "дом ") && strings.IndexFunc(key, unicode.IsDigit) >= 0 {
		return matches, true, nil
	}
	if len(matches) > 0 {
		hits = matches
	}
	return hits[:min(3, len(hits))], false, nil
}
