package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"freightflow/internal/identity"
	"freightflow/internal/platform/dbtest"
	"freightflow/internal/platform/session"
	"freightflow/internal/workspaces"
)

func TestWorkspaceRoutes(t *testing.T) {
	ctx := t.Context()
	pool := dbtest.New(t)
	sessions := session.New(pool, false)
	ids := identity.NewService(pool, nil)
	if err := ids.SyncBuiltinRoles(ctx); err != nil {
		t.Fatal(err)
	}
	u, err := ids.CreateUser(ctx, nil, identity.CreateUserInput{Email: "member@example.org", Name: "Участник", Password: "рабочая группа 2026!", Roles: []string{identity.RoleAnalyst}}, identity.RequestMeta{})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mountWorkspaces(mux, pool, ids, sessions, true, nil)
	handler := sessions.LoadAndSave(mux)
	var cookie *http.Cookie
	check := func(method, path, body string, header bool, want int) string {
		t.Helper()
		r := httptest.NewRequest(method, "/api/workspaces/"+path, strings.NewReader(body))
		if cookie != nil {
			r.AddCookie(cookie)
		}
		if header {
			r.Header.Set("X-FreightFlow-Action", "workspace")
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %q: %d вместо %d, %s", method, path, w.Code, want, w.Body.String())
		}
		if w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("ответ может попасть в кеш")
		}
		return w.Body.String()
	}
	check("GET", "", "", false, 401)
	w := httptest.NewRecorder()
	sessions.LoadAndSave(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		if err := sessions.Login(r.Context(), u.ID); err != nil {
			t.Fatal(err)
		}
	})).ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
	cookie = w.Result().Cookies()[0]
	check("GET", "", "", false, 200)
	input := `{"organization":"Север","name":"Доставка"}`
	check("POST", "", input, false, 403)
	check("POST", "", input+input, true, 400)
	check("POST", "", `{"action":"delete"}`, true, 400)
	check("POST", "", input, true, 200)
	check("POST", "", input, true, 409)
	var spaces []workspaces.Space
	if err = json.Unmarshal([]byte(check("GET", "", "", false, 200)), &spaces); err != nil || len(spaces) != 1 {
		t.Fatalf("список %+v %v", spaces, err)
	}
	id := spaces[0].ID.String()
	check("GET", id, "", false, 200)
	check("GET", id+"/facilities/bad-id", "", false, 400)
	check("POST", id+"/rename", `{"name":"Новая группа"}`, true, 200)
	check("POST", id+"/comment", `{"body":"Проверка"}`, true, 400)
	check("POST", id+"/create", input, true, 400)
	check("POST", id+"/create_project", `{"name":"Точки выгрузки"}`, true, 200)
	var details workspaces.Details
	if err = json.Unmarshal([]byte(check("GET", id, "", false, 200)), &details); err != nil || len(details.Projects) != 1 {
		t.Fatal(err)
	}
	project := details.Projects[0].ID.String()
	createTask := `{"project":{"op":"create","card":{"kind":"task","title":"Проверка","priority":"high","status":"todo"}}}`
	check("POST", id+"/project/"+project, createTask, false, 403)
	check("POST", id+"/project/"+project, createTask, true, 200)
	check("GET", "agenda", "", false, 200)
	check("GET", id+"/projects/"+project+"?since=1", "", false, 200)
	check("GET", id+"/projects/"+project+"?since=-1", "", false, 400)
	check("GET", id+"/projects/"+project+"?card=bad", "", false, 400)
	var board workspaces.Board
	if err = json.Unmarshal([]byte(check("GET", id+"/projects/"+project, "", false, 200)), &board); err != nil || len(board.Cards) != 1 {
		t.Fatal(err)
	}
	check("POST", id+"/delete", "null", true, 400)
	check("POST", id+"/delete", "{}", true, 200)
	check("GET", id, "", false, 404)
}
