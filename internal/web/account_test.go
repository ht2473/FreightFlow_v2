package web

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"freightflow/internal/identity"
	"freightflow/internal/platform/mail"
)

type testInbox chan mail.Message

func (in testInbox) Send(_ context.Context, msg mail.Message) error {
	in <- msg
	return nil
}

func TestAccountLinks(t *testing.T) {
	t.Parallel()
	inbox := make(testInbox, 2)
	f := newFixture(t, func(d *Deps) { d.Mailer = inbox })
	admin := f.user(t, "manager@example.org", identity.RoleAdmin)
	actor, err := f.identity.Principal(t.Context(), admin.ID)
	if err != nil {
		t.Fatal(err)
	}
	const address = "guest@example.org"
	token, err := f.identity.CreateInvite(t.Context(), actor, address, identity.RoleViewer, identity.RequestMeta{})
	if err != nil {
		t.Fatal(err)
	}
	invite := f.srv.URL + "/invite/" + token
	c := f.client(t)
	if resp, _ := get(t, c, invite); resp.StatusCode != http.StatusOK {
		t.Fatalf("invite form: %d", resp.StatusCode)
	}
	resp, _ := post(t, c, invite, url.Values{"name": {"Получатель"}, "password": {testPassword}})
	expectRedirect(t, resp, "/")
	c = f.client(t)
	if resp, _ := get(t, c, invite); resp.StatusCode != http.StatusNotFound {
		t.Fatalf("used invite: %d", resp.StatusCode)
	}
	forgot := f.srv.URL + "/password/forgot"
	for _, email := range []string{"unknown@example.org", address} {
		res, body := post(t, c, forgot, url.Values{"email": {email}})
		if res.StatusCode != http.StatusOK || !strings.Contains(body, "Проверьте почту") {
			t.Fatalf("forgot: %d", res.StatusCode)
		}
	}
	if len(inbox) != 1 {
		t.Fatalf("messages: %d", len(inbox))
	}
	msg := <-inbox
	_, tail, ok := strings.Cut(msg.Text, "http://test.local/password/reset/")
	if !ok || msg.To != address {
		t.Fatal("wrong reset link or recipient")
	}
	key, _, _ := strings.Cut(tail, "\n")
	reset := f.srv.URL + "/password/reset/" + key
	if res, _ := get(t, c, reset); res.StatusCode != http.StatusOK {
		t.Fatalf("reset form: %d", res.StatusCode)
	}
	const replacement = "другой тестовый пароль 27"
	form := url.Values{"password": {replacement}}
	if res, _ := post(t, c, reset, form); res.StatusCode != http.StatusOK {
		t.Fatalf("reset: %d", res.StatusCode)
	}
	if res, _ := post(t, c, reset, form); res.StatusCode != http.StatusNotFound {
		t.Fatalf("used reset: %d", res.StatusCode)
	}
	resp, _ = post(t, c, f.srv.URL+"/login", url.Values{"email": {address}, "password": {replacement}})
	expectRedirect(t, resp, "/")
}
