package routing

import (
	"context"
	"slices"
	"time"
)

// truckRoutes сохраняет основной путь. Если служба не вернула достаточно
// вариантов, пробуем короткий путь и путь с меньшим приоритетом магистралей
// и платных дорог. Точки, габариты, время и исключённые зоны не меняются.
func (c *Client) truckRoutes(ctx context.Context, req RouteRequest) ([]Route, error) {
	limit := 1 + min(max(req.Alternates, 0), 2)
	if len(req.Locations) > 2 {
		// У Valhalla штатные альтернативы строятся между двумя точками.
		req.Alternates = 0
	}
	routes, err := c.Route(ctx, req)
	if err != nil {
		return nil, err
	}
	distinct := make([]Route, 0, limit)
	add := func(options []Route) {
		for _, candidate := range options {
			if len(distinct) == limit {
				break
			}
			if len(candidate.Legs) != len(req.Locations)-1 || slices.ContainsFunc(candidate.Legs, func(leg Leg) bool { return len(leg.Shape) < 2 }) {
				continue
			}
			duplicate := slices.ContainsFunc(distinct, func(r Route) bool {
				return slices.EqualFunc(r.Legs, candidate.Legs, func(a, b Leg) bool { return slices.Equal(a.Shape, b.Shape) })
			})
			if !duplicate {
				distinct = append(distinct, candidate)
			}
		}
	}
	add(routes)
	if len(distinct) == 0 {
		return nil, ErrNoRoute
	}
	if len(distinct) >= limit || req.Truck == nil {
		return distinct, nil
	}
	// Дополнительные варианты не должны задерживать успешный расчёт при сбое службы.
	extras, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
	defer cancel()
	req.Alternates = 0
	shortest, local := *req.Truck, *req.Truck
	shortest.Shortest = true
	zero := 0.0
	local.UseHighways = &zero
	local.UseTolls = &zero
	for _, profile := range []*Truck{&shortest, &local} {
		if len(distinct) >= limit || extras.Err() != nil {
			break
		}
		req.Truck = profile
		if variants, err := c.Route(extras, req); err == nil {
			add(variants)
		}
	}
	return distinct, nil
}
