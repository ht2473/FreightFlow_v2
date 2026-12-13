package scenario

import "testing"

func TestMatrixLimit(t *testing.T) {
	s := New(nil, nil, nil, nil)
	for n, want := range map[int]int{-1: 1, 0: 1, 1: 1, 2: 2, 99: 4} {
		if got := s.WithMatrixWorkers(n).workers; got != want || s.workers != 1 {
			t.Fatalf("matrix limit %d: got %d, want %d", n, got, want)
		}
	}
}
