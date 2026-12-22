package notify

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

var ErrInboxChanged = errors.New("список уведомлений изменился")

// Версия учитывает весь набор идентификаторов, в том числе за пределами первой страницы.
const archiveVersion = `encode(sha256(convert_to(coalesce(string_agg(id::text, ',' ORDER BY id), ''),'UTF8')),'hex')`

// DeleteNotifications удаляет только записи выбранной папки текущего получателя.
// Для очистки всего архива требуется подтверждённая клиентом версия.
func (s *Service) DeleteNotifications(ctx context.Context, userID uuid.UUID, ids []uuid.UUID, all bool, op, version string) (int64, error) {
	switch op {
	case "clearArchive":
		if !all || len(ids) != 0 || version == "" {
			return 0, invalid("подтвердите очистку архива")
		}
	case "deleteInbox", "deleteArchived":
		if all || len(ids) == 0 || len(ids) > 200 || version != "" {
			return 0, invalid("выберите уведомления для удаления")
		}
	default:
		return 0, invalid("неизвестное действие")
	}
	var count int64
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var selected []uuid.UUID
		var actual string
		err := tx.QueryRow(ctx, `SELECT array_agg(id), `+archiveVersion+` FROM (
      SELECT id FROM notify.notification
      WHERE user_id=$1 AND (archived_at IS NOT NULL)=$2 AND ($3 OR id=ANY($4::uuid[]))
      ORDER BY id FOR UPDATE
    ) AS selected`, userID, op != "deleteInbox", all, ids).Scan(&selected, &actual)
		if err != nil {
			return err
		}
		if (all && actual != version) || (!all && len(selected) != len(ids)) {
			return ErrInboxChanged
		}
		// Внешний ключ доставки имеет ON DELETE CASCADE. Сохраняем задания и журнал.
		if _, err = tx.Exec(ctx, `UPDATE notify.delivery SET notification_id=NULL
      WHERE user_id=$1 AND notification_id=ANY($2::uuid[])`, userID, selected); err != nil {
			return err
		}
		result, err := tx.Exec(ctx, `DELETE FROM notify.notification WHERE user_id=$1 AND id=ANY($2::uuid[])`, userID, selected)
		count = result.RowsAffected()
		return err
	})
	return count, err
}
