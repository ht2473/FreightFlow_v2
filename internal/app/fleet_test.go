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

func TestDriverRoutes(t *testing.T) {
	ctx := t.Context()
	pool := dbtest.New(t)
	ids := identity.NewService(pool, nil)
	if err := ids.SyncBuiltinRoles(ctx); err != nil {
		t.Fatal(err)
	}
	create := func(role string) identity.Principal {
		t.Helper()
		u, err := ids.CreateUser(ctx, nil, identity.CreateUserInput{
			Email: role + "@example.org", Name: role,
			Password: "рабочая группа 2026!", Roles: []string{role},
		}, identity.RequestMeta{})
		if err != nil {
			t.Fatal(err)
		}
		p, err := ids.Principal(ctx, u.ID)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	owner, driver := create(identity.RoleOperator), create(identity.RoleDriver)
	if len(driver.Permissions) != 1 || !driver.Has(identity.PermFleetDrive) {
		t.Fatalf("Права водителя: %v", driver.Permissions)
	}
	team := workspaces.New(pool, ids)
	space, err := team.Apply(ctx, owner, workspaces.Command{Action: "create", Organization: "Север", Name: "Доставка"})
	if err != nil {
		t.Fatal(err)
	}
	member := func(action string) {
		t.Helper()
		if _, e := team.Apply(ctx, owner, workspaces.Command{Action: action, Space: space, Role: "reader", Email: driver.Email, Target: driver.UserID}); e != nil {
			t.Fatal(e)
		}
	}
	member("add_member")
	sessions := session.New(pool, false)
	mux := http.NewServeMux()
	mountFleet(mux, pool, ids, sessions, true, nil, nil)
	mountWorkspaces(mux, pool, ids, sessions, true, nil)
	serve := sessions.LoadAndSave(mux)
	login := httptest.NewRecorder()
	sessions.LoadAndSave(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		if e := sessions.Login(r.Context(), driver.UserID); e != nil {
			t.Fatal(e)
		}
	})).ServeHTTP(login, httptest.NewRequest("GET", "/", nil))
	cookie := login.Result().Cookies()[0]
	request := func(path string, command *fleet.Command, want int) string {
		t.Helper()
		method, body := "GET", ""
		if command != nil {
			method = "POST"
			raw, e := json.Marshal(command)
			if e != nil {
				t.Fatal(e)
			}
			body = string(raw)
		}
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.AddCookie(cookie)
		r.Header.Set("X-FreightFlow-Action", "fleet")
		w := httptest.NewRecorder()
		serve.ServeHTTP(w, r)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s %s: %d вместо %d, %s", method, path, w.Code, want, w.Body.String())
		}
		return w.Body.String()
	}
	s := fleet.Service{Pool: pool, Audit: ids}
	day := time.Now().In(time.FixedZone("MSK", 3*3600)).Format(time.DateOnly)
	path := "/api/driver/" + space.String() + "/" + day
	const list = "/api/driver/assignments"
	request("/api/workspaces/"+space.String(), nil, 403)
	request("/api/v1/fleet/"+space.String()+"/"+day, nil, 403)
	request(path, nil, 404)
	if result := request(list, nil, 200); strings.TrimSpace(result) != `{"assignments":[]}` {
		t.Fatalf("Без назначений: %s", result)
	}

	vehicles := []fleet.Vehicle{{ID: "v1", Name: "Фургон"}, {ID: "v2", Name: "Чужая машина"}}
	if _, err = pool.Exec(ctx, "INSERT INTO team.fleet (space_id,revision,vehicles) VALUES ($1,1,$2)", space, vehicles); err != nil {
		t.Fatal(err)
	}
	shift := fleet.Day{
		Departure: "08:00", Depot: &fleet.Location{Label: "Склад"},
		Orders: []fleet.Order{{ID: "o1", Number: "А-1"}, {ID: "o2", Number: "Чужой заказ"}},
		Trips: []fleet.Trip{
			{ID: "t1", VehicleID: "v1", Stops: []string{"o1"}, Dispatcher: owner.UserID.String()},
			{ID: "t2", VehicleID: "v2", Stops: []string{"o2"}, Dispatcher: owner.UserID.String(), DriverID: owner.UserID.String(), Assignment: "other"},
		},
	}
	if _, err = pool.Exec(ctx, "INSERT INTO team.dispatch (space_id,service_date,manifest) VALUES ($1,$2::text::date,$3)", space, day, shift); err != nil {
		t.Fatal(err)
	}
	revision := int64(1)
	assign := fleet.Command{Revision: &revision, Action: "assignDriver", VehicleID: "v1", TripID: "t1", DriverID: driver.UserID.String()}
	b, err := s.Dispatch(ctx, owner, space, day, &assign)
	if err != nil || len(b.Drivers) != 2 || len(b.Members) != 1 {
		t.Fatalf("Назначение: %v, %v, %v", err, b.Drivers, b.Members)
	}
	revision = b.Revision
	b, err = s.Dispatch(ctx, owner, space, day, &fleet.Command{Revision: &revision, Action: "start", VehicleID: "v1", TripID: "t1"})
	if err != nil {
		t.Fatal(err)
	}
	revision = b.Revision
	if result := request(list, nil, 200); !strings.Contains(result, `"trips":1,"active":1`) {
		t.Fatalf("Личные смены: %s", result)
	}
	check := func(body string) fleet.Board {
		t.Helper()
		var own fleet.Board
		if e := json.Unmarshal([]byte(body), &own); e != nil || !own.Editable || len(own.Dates) != 1 || len(own.Trips) != 1 ||
			len(own.Vehicles) != 1 || len(own.Orders) != 1 || strings.Contains(body, "Чуж") || own.Trips[0].ID != "t1" {
			t.Fatalf("Состав личной смены: %v, %s", e, body)
		}
		revision = own.Revision
		return own
	}
	check(request(path, nil, 200))
	request(path, &assign, 403)
	request(path, &fleet.Command{Revision: &revision, Action: "driverPosition", VehicleID: "v2", TripID: "t2", Assignment: "other"}, 404)
	command := fleet.Command{
		Revision: &revision, Action: "driverPosition", VehicleID: "v1", TripID: "t1", Assignment: b.Trips[0].Assignment,
		Position: &fleet.DriverPosition{Lon: 37.6, Lat: 55.7, At: time.Now().UTC(), Accuracy: 12},
	}
	if own := check(request(path, &command, 200)); own.Trips[0].Position == nil {
		t.Fatal("Позиция не появилась в рейсе")
	}
	command.Action, command.Position = "driverEvent", nil
	command.Event = &fleet.DriverEvent{ID: uuid.NewString(), Kind: "arrived", OrderID: "o1", At: time.Now().UTC()}
	check(request(path, &command, 200))
	member("remove_member")
	request(path, nil, 404)
	member("add_member")
	request(path, &command, 404)
	b, err = s.Dispatch(ctx, owner, space, day, nil)
	if err != nil || len(b.Trips) != 2 || b.Trips[0].Position != nil || b.Trips[0].DriverID != "" || b.Trips[1].Assignment != "other" {
		t.Fatalf("После отзыва доступа: %v, %+v", err, b.Trips)
	}
	revision = b.Revision
	b, err = s.Dispatch(ctx, owner, space, day, &assign)
	if err != nil {
		t.Fatal(err)
	}
	revision = b.Revision
	request(path, &command, 409)
	command.Assignment = b.Trips[0].Assignment
	command.Event = &fleet.DriverEvent{ID: uuid.NewString(), Kind: "delivered", OrderID: "o1", At: time.Now().UTC()}
	if own := check(request(path, &command, 200)); own.Trips[0].Finished == nil {
		t.Fatal("Доставка не завершена")
	}
	member("remove_member")
	member("add_member")
	request(path, nil, 404)
}
