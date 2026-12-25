package tiles

import "testing"

func TestOutOfGrid(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		z    uint8
		x, y uint32
	}{{32, 0, 0}, {1, 2, 0}, {3, 0, 8}, {31, 1 << 31, 0}, {0, 0, ^uint32(0)}} {
		if _, _, err := new(Service).Tile(t.Context(), Layer{}, c.z, c.x, c.y); err == nil {
			t.Errorf("accepted %+v", c)
		}
	}
}
