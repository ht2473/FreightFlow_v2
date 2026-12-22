package scenario

import (
	"reflect"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func BenchmarkDeltaRows(b *testing.B) {
	ents := make([]entity, 1587)
	vals := make([]float64, len(ents))
	for i := range ents {
		ents[i].key = uuid.NewString()
		vals[i] = float64(i)
	}
	targets := []string{"mkad", "ttk", "center", "rail_freight"}
	id := uuid.New()
	results := map[string]kindResult{}
	for _, k := range targets {
		results[k] = kindResult{vals, vals}
	}
	for b.Loop() {
		consume(b, deltaRows(id, ents, targets, results, &variant{}, &variant{}))
	}
}

func consume(b *testing.B, s pgx.CopyFromSource) {
	var count int
	for s.Next() {
		v, err := s.Values()
		if err != nil || len(v) != 7 {
			b.Fatal(err)
		}
		count++
	}
	if count != 6348 || s.Err() != nil {
		b.Fatal(count, s.Err())
	}
}

func TestDeltaRows(t *testing.T) {
	id := uuid.New()
	ents := []entity{{key: "A"}, {key: "B"}}
	targets := []string{"mkad", "center"}
	results := map[string]kindResult{"mkad": {[]float64{1, -1}, []float64{2, 3}}, "center": {[]float64{4, 5}, []float64{-1, 6}}}
	src := deltaRows(id, ents, targets, results, &variant{}, &variant{blocked: map[int]bool{1: true}})
	for _, k := range targets {
		for i, e := range ents {
			if !src.Next() {
				t.Fatal("missing row")
			}
			row, err := src.Values()
			bm, bs := cell(results[k].base[i], false)
			sm, ss := cell(results[k].scen[i], i == 1)
			if err != nil || !reflect.DeepEqual(row, []any{id, e.key, k, bm, sm, bs, ss}) {
				t.Fatalf("%v %v", row, err)
			}
		}
	}
	if src.Next() || src.Err() != nil {
		t.Fatal("unexpected end")
	}
}
