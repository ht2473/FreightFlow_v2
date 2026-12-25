package scenario

import (
	"context"
	"errors"
	"fmt"
	"math"

	"github.com/jackc/pgx/v5"
)

// closingName вызывается и при создании, и при расчёте. Между ними реестр мог измениться.
func (s *Service) closingName(ctx context.Context, p Params) (string, error) {
	if p.ClosedFacilityID == nil {
		return "", nil
	}
	var name string
	err := s.pool.QueryRow(ctx, `SELECT coalesce(nullif(f.name,''),ft.name) FROM infra.facility f
  JOIN ref.facility_type ft ON ft.code=f.type_code WHERE f.id=$1 AND f.status='active'`, *p.ClosedFacilityID).Scan(&name)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", invalid("объект для закрытия не найден в действующем реестре")
	}
	return name, err
}

// coverage объединяет зоны обслуживания выбранных точек для каждого лимита времени.
// Изохрона новой точки на базовом графе описывает возможность проезда, но в исходной
// сети обслуживания этой точки ещё нет. Совпадающие части контуров учитываем один раз.
func (s *Service) coverage(ctx context.Context, sc *Scenario) ([]IsoSummary, error) {
	rows, err := s.pool.Query(ctx, `
  WITH service AS (
   SELECT i.minutes,i.variant, ST_Area(ST_Union(i.geom)::geography)/1e6 AS km2
   FROM scenario.isochrone i
   LEFT JOIN infra.facility f ON f.id=nullif(i.origin,'new')::uuid
   WHERE i.scenario_id=$1 AND (f.status='active' OR i.origin='new' AND i.variant='scenario')
   GROUP BY i.minutes,i.variant
  )
  SELECT minutes,
         coalesce(max(km2) FILTER(WHERE variant='base'),0),
         coalesce(max(km2) FILTER(WHERE variant='scenario'),0)
  FROM service GROUP BY minutes ORDER BY minutes`, sc.ID)
	if err != nil {
		return nil, fmt.Errorf("service coverage: %w", err)
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (IsoSummary, error) {
		x := IsoSummary{Origin: "coverage", Name: "Охват выбранных объектов"}
		err := r.Scan(&x.Minutes, &x.BaseKm2, &x.ScenarioKm2)
		x.BaseKm2 = math.Round(x.BaseKm2*100) / 100
		x.ScenarioKm2 = math.Round(x.ScenarioKm2*100) / 100
		return x, err
	})
}
