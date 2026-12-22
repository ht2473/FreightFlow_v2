package session

import (
	"context"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// LoginTimes возвращает время входа без содержимого сеанса. Вызывается по запросу администратора.
func (m *Manager) LoginTimes(ctx context.Context, user uuid.UUID, after time.Time) ([]time.Time, error) {
	times := []time.Time{}
	err := m.Iterate(ctx, func(c context.Context) error {
		id, at, ok := m.UserID(c)
		if ok && id == user && !at.Before(after.Add(-time.Second)) {
			times = append(times, at.UTC())
		}
		return nil
	})
	slices.SortFunc(times, func(a, b time.Time) int { return b.Compare(a) })
	return times, err
}

// RevokeLogins завершает сеансы в транзакции с аудитом. Если задан момент входа,
// он должен соответствовать ровно одному сеансу пользователя.
func (m *Manager) RevokeLogins(ctx context.Context, tx pgx.Tx, user uuid.UUID, at *time.Time) error {
	rows, err := tx.Query(ctx, `SELECT token, data FROM core.session WHERE expiry > now() AND octet_length(data)>0`)
	if err != nil {
		return err
	}
	defer rows.Close()
	var selected []string
	for rows.Next() {
		var token string
		var data []byte
		if err := rows.Scan(&token, &data); err != nil {
			return err
		}
		_, values, err := m.Codec.Decode(data)
		if err != nil {
			return err
		}
		id, _ := values[keyUserID].(string)
		start, ok := values[keyAuthAt].(time.Time)
		if id == user.String() && ok && (at == nil || start.Equal(*at)) {
			selected = append(selected, token)
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if at != nil && len(selected) > 1 {
		return pgx.ErrTooManyRows
	}
	if len(selected) == 0 && at == nil {
		return nil
	}
	// Пустая запись до истечения срока защищает от повторного сохранения
	// старого сеанса параллельным запросом с продлением времени простоя.
	tag, err := tx.Exec(ctx, `UPDATE core.session SET data=''::bytea WHERE token=ANY($1::text[]) AND expiry>now() AND octet_length(data)>0`, selected)
	if err != nil {
		return err
	}
	if at != nil && tag.RowsAffected() != 1 {
		return pgx.ErrNoRows
	}
	return nil
}
