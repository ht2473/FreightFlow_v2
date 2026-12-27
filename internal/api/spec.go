package api

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"sync"

	"go.yaml.in/yaml/v3"

	spec "freightflow/api"
)

// SpecJSON отдаёт спецификацию API в JSON (GET /api/v1/openapi.json) — для страницы
// документации в системе и генераторов клиентов. Спецификация не секретна: без входа.
func SpecJSON() (http.Handler, error) {
	var doc map[string]any
	if err := yaml.Unmarshal(spec.Spec, &doc); err != nil {
		return nil, fmt.Errorf("parse openapi: %w", err)
	}
	var fleet struct{ Paths, Schemas map[string]any }
	if err := yaml.Unmarshal(spec.Fleet, &fleet); err != nil {
		return nil, fmt.Errorf("parse fleet operations: %w", err)
	}
	paths, _ := doc["paths"].(map[string]any)
	components, _ := doc["components"].(map[string]any)
	schemas, _ := components["schemas"].(map[string]any)
	tags, _ := doc["tags"].([]any)
	if paths == nil || schemas == nil || len(fleet.Paths) == 0 || len(fleet.Schemas) == 0 {
		return nil, fmt.Errorf("missing OpenAPI paths or schemas")
	}
	maps.Copy(paths, fleet.Paths)
	maps.Copy(schemas, fleet.Schemas)
	doc["tags"] = append(tags, map[string]string{"name": "fleet", "description": "Автопарк и смены"})
	var (
		once sync.Once
		body []byte
		err  error
	)
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		once.Do(func() { body, err = json.Marshal(doc) })
		if err != nil {
			http.Error(w, "spec", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "public, max-age=300")
		_, _ = w.Write(body)
	}), nil
}
