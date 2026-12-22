package tiles

import "testing"

func TestSnapshotRing(t *testing.T) {
	if !validRing([][]float64{{37, 55}, {37, 56}, {38, 55}, {37, 55}}) {
		t.Fatal("closed ring rejected")
	}
	for _, v := range [][][]float64{nil, {{37, 55}, {37, 56}, {38, 55}, {38, 56}}, {{37, 55}, {}, {38, 55}, {37, 55}}, {{37, 55}, {37, 90}, {38, 55}, {37, 55}}} {
		if validRing(v) {
			t.Fatal("invalid ring accepted")
		}
	}
}
