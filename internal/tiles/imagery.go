package tiles

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"

	"freightflow/internal/identity"
)

// Подложки подготовлены заранее. Из запроса в путь попадают только проверенные координаты и выпуск.
func (h *Handler) imagery(w http.ResponseWriter, r *http.Request) {
	p, ok := h.d.Auth.Principal(r)
	if !ok {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	if !p.Has(identity.PermMapView) {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	edition := r.PathValue("edition")
	z, x, y, ok := parseTile(r, ".webp")
	if !ok || z < 5 || z > 13 || (edition != "20261101" && edition != "20260910") {
		http.NotFound(w, r)
		return
	}
	name := filepath.Join(h.d.Basemap.dataDir, "imagery", edition, fmt.Sprintf("%d/%d/%d.webp", z, x, y))
	f, err := os.Open(name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=86400")
	w.Header().Set("Content-Type", "image/webp")
	http.ServeContent(w, r, st.Name(), st.ModTime(), f)
}
