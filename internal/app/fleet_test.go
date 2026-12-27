package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"freightflow/internal/fleet"
	"freightflow/internal/identity"
	"freightflow/internal/platform/dbtest"
	"freightflow/internal/platform/session"
	"freightflow/internal/workspaces"
)

func TestFleetAPI(t *testing.T) {
	ctx := t.Context()
	pool := dbtest.New(t)
	ids := identity.NewService(pool, nil)
	if err := ids.SyncBuiltinRoles(ctx); err != nil {
		t.Fatal(err)
	}
	u, err := ids.CreateUser(ctx, nil, identity.CreateUserInput{Email: "fleet@example.org", Name: "Диспетчер", Password: "рабочая группа 2026!", Roles: []string{identity.RoleOperator}}, identity.RequestMeta{})
	if err != nil {
		t.Fatal(err)
	}
	p, err := ids.Principal(ctx, u.ID)
	if err != nil {
		t.Fatal(err)
	}
	space, err := workspaces.New(pool, ids).Apply(ctx, p, workspaces.Command{Action: "create", Organization: "Север", Name: "Доставка"})
	if err != nil {
		t.Fatal(err)
	}
	token := func(perm identity.Permission) string {
		t.Helper()
		secret, _, e := ids.CreateAPIToken(ctx, p, "Учёт", []identity.Permission{perm}, nil, identity.RequestMeta{})
		if e != nil {
			t.Fatal(e)
		}
		return secret
	}
	key := token(identity.PermFleetManage)
	sessions := session.New(pool, false)
	mux := http.NewServeMux()
	mountFleet(mux, pool, ids, sessions, false, nil, nil)
	serve := sessions.LoadAndSave(mux)
	day := time.Now().In(time.FixedZone("MSK", 3*3600)).Format(time.DateOnly)
	call := func(target uuid.UUID, auth, body string, want int) fleet.Board {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "POST"
		}
		r := httptest.NewRequest(method, "/api/v1/fleet/"+target.String()+"/"+day, strings.NewReader(body))
		if auth != "" {
			r.Header.Set("Authorization", "Bearer "+auth)
		}
		w := httptest.NewRecorder()
		serve.ServeHTTP(w, r)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("ответ %d вместо %d, %s", w.Code, want, w.Body.String())
		}
		var b fleet.Board
		if want == 200 {
			if e := json.Unmarshal(w.Body.Bytes(), &b); e != nil {
				t.Fatal(e)
			}
		}
		return b
	}
	call(space, "", "", 401)
	call(space, token(identity.PermRoutingUse), "", 403)
	call(uuid.New(), key, "", 404)
	call(space, key, `{"action":"vehicle","revision":0,"profile":"van_35","name":"А","kg":1600,"liters":3000}`, 400)
	truck := `{"action":"vehicle","revision":0,"profile":"van_35","name":"А","kg":1200,"liters":3000}`
	b := call(space, key, truck, 200)
	if len(b.Vehicles) != 1 || len(b.Members) != 1 || b.Revision != 1 {
		t.Fatalf("Машина не добавлена %+v", b)
	}
	call(space, key, truck, 409)
	call(space, key, `{"action":"shift","revision":1,"point":{"label":"Склад","lon":37.65,"lat":55.74},"clock":"08:00"}`, 200)
	call(space, key, `{"action":"order","revision":2,"name":"A1","point":{"label":"Получатель","lon":37.66,"lat":55.76},"clock":"09:00","kg":25,"liters":700}`, 200)
	b = call(space, key, `{"action":"plan","revision":3}`, 200)
	if len(b.Trips) != 1 || len(b.Dates) != 1 || len(b.Orders) != 1 {
		t.Fatalf("Смена %+v", b)
	}
	id := b.Trips[0].VehicleID
	call(space, key, fmt.Sprintf(`{"action":"availability","revision":4,"vehicleId":%q}`, id), 409)
	call(space, key, fmt.Sprintf(`{"action":"start","revision":4,"vehicleId":%q}`, id), 200)
	call(space, key, fmt.Sprintf(`{"action":"deliver","revision":5,"vehicleId":%q,"id":%q}`, id, b.Orders[0].ID), 200)
	b = call(space, key, "", 200)
	order := `{"name":"B2","point":{"label":"Получатель","lon":37.66,"lat":55.76},"clock":"12:30","kg":20,"liters":40}`
	call(space, key, fmt.Sprintf(`{"revision":6,"action":"importOrders","orders":[%s,%s]}`, order, order), 400)
	if after := call(space, key, "", 200); after.Revision != 6 || len(after.Orders) != 1 {
		t.Fatal("Частичная загрузка заказов")
	}
	saved := call(space, key, fmt.Sprintf(`{"revision":6,"action":"importOrders","orders":[%s]}`, order), 200)
	if saved.Revision != 7 || len(saved.Orders) != 2 {
		t.Fatal("Пакет заказов не сохранён")
	}
	if b.Trips[0].Finished == nil || b.Orders[0].Delivered == nil {
		t.Fatal("Нет фактического времени доставки")
	}
}
