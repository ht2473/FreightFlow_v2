package session

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"freightflow/internal/platform/dbtest"
)

func TestSessionSelection(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	pool := dbtest.New(t)
	m := New(pool, false)
	user, other := uuid.New(), uuid.New()
	login := func(id uuid.UUID) time.Time {
		c, err := m.Load(ctx, "")
		if err != nil {
			t.Fatal(err)
		}
		if err := m.Login(c, id); err != nil {
			t.Fatal(err)
		}
		_, at, _ := m.UserID(c)
		if _, _, err := m.Commit(c); err != nil {
			t.Fatal(err)
		}
		return at
	}
	first, second, third := login(user), login(user), login(other)
	var pending context.Context
	if err := m.Iterate(ctx, func(c context.Context) error {
		id, at, _ := m.UserID(c)
		if id == user && at.Equal(first) {
			pending = c
		}
		return nil
	}); err != nil || pending == nil {
		t.Fatal("session not found", err)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := tx.Rollback(ctx); err != nil && !errors.Is(err, pgx.ErrTxClosed) {
			t.Error(err)
		}
	}()
	if m.RevokeLogins(ctx, tx, user, &third) == nil {
		t.Fatal("different account")
	}
	if err := m.RevokeLogins(ctx, tx, user, &first); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	m.Put(pending, "late", true)
	if _, _, err := m.Commit(pending); err != nil {
		t.Fatal(err)
	}
	for id, at := range map[uuid.UUID]time.Time{user: second, other: third} {
		list, err := m.LoginTimes(ctx, id, time.Time{})
		if err != nil || len(list) != 1 || !list[0].Equal(at) {
			t.Fatal(list, err)
		}
	}
}
