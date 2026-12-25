package app

import (
	"bufio"
	"errors"
	"fmt"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"freightflow/internal/identity"
	"freightflow/internal/platform/dbtest"
	"freightflow/internal/platform/mail"
	"freightflow/internal/platform/problem"
)

func TestPersonal(t *testing.T) {
	ctx := t.Context()
	s := personal{pool: dbtest.New(t)}
	a, b := uuid.New(), uuid.New()
	if _, err := s.pool.Exec(ctx, `INSERT INTO core.app_user (id,email,name) VALUES($1,'a@example.com','А'),($2,'b@example.com','Б')`, a, b); err != nil {
		t.Fatal(err)
	}
	m := material{Folder: "Север", Title: "Складской узел", Kind: "facility", Href: "/facilities/" + uuid.NewString(), Note: "Проверить подъезд"}
	for _, href := range []string{"https://example.com", "/reports", "//example.com", "/facilities/invalid"} {
		bad := m
		bad.Href = href
		if validMaterial(bad) {
			t.Fatal(href)
		}
	}
	if err := s.apply(ctx, a, edit{Action: "save", Item: m}); err != nil {
		t.Fatal(err)
	}
	rows, err := s.list(ctx, a)
	if err != nil || len(rows) != 1 {
		t.Fatal(rows, err)
	}
	if other, err := s.list(ctx, b); err != nil || len(other) > 0 {
		t.Fatal(other, err)
	}
	m = rows[0]
	m.Note = "Подъезд проверен"
	if err := s.apply(ctx, b, edit{Action: "remove", ID: m.ID}); !errors.Is(err, problem.Conflict) {
		t.Fatal(err)
	}
	if err := s.apply(ctx, b, edit{Action: "save", Item: m}); !errors.Is(err, problem.Conflict) {
		t.Fatal(err)
	}
	if err := s.apply(ctx, a, edit{Action: "save", Item: m}); err != nil {
		t.Fatal(err)
	}
	if err := s.apply(ctx, a, edit{Action: "rename", Folder: "Север", Name: "Запад"}); err != nil {
		t.Fatal(err)
	}
	if rows, err = s.list(ctx, a); err != nil || len(rows) != 1 || rows[0].Note != m.Note || rows[0].Folder != "Запад" {
		t.Fatal(rows, err)
	}
	if err := s.apply(ctx, a, edit{Action: "remove", ID: m.ID}); err != nil {
		t.Fatal(err)
	}
	if rows, err = s.list(ctx, a); err != nil || len(rows) != 0 {
		t.Fatal(rows, err)
	}
	actor := identity.Principal{UserID: a, Email: "a@example.com"}
	if err = s.sendTest(ctx, actor); !errors.Is(err, problem.Unavailable) {
		t.Fatal(err)
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	rcpt := make(chan string, 1)
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
		_, _ = fmt.Fprint(conn, "220 localhost ESMTP\r\n")
		scan := bufio.NewScanner(conn)
		for scan.Scan() {
			line := scan.Text()
			switch {
			case strings.HasPrefix(line, "RCPT TO:"):
				rcpt <- line
			case line == "DATA":
				_, _ = fmt.Fprint(conn, "354 go ahead\r\n")
				for scan.Scan() && scan.Text() != "." {
				}
			case line == "QUIT":
				_, _ = fmt.Fprint(conn, "221 bye\r\n")
				return
			}
			_, _ = fmt.Fprint(conn, "250 OK\r\n")
		}
	}()
	s.configured = true
	s.mailer = mail.NewSender(mail.Config{Host: "127.0.0.1", Port: listener.Addr().(*net.TCPAddr).Port, From: "system@example.com"})
	if err = s.sendTest(ctx, actor); err != nil {
		t.Fatal(err)
	}
	select {
	case to := <-rcpt:
		if !strings.Contains(to, actor.Email) {
			t.Fatal(to)
		}
	default:
		t.Fatal("нет адресата")
	}
	if err = s.sendTest(ctx, actor); !errors.Is(err, problem.TooMany) {
		t.Fatal(err)
	}
}
