package ingest

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// publication держит изменения домена до окончания проверок.
// Долгие операции до первого Update не занимают соединение с БД.
type publication struct {
	pool     *pgxpool.Pool
	tx       pgx.Tx
	dir, dst string
}

func (p *publication) update(ctx context.Context, apply func(pgx.Tx) error) error {
	if p.tx == nil {
		tx, err := p.pool.Begin(ctx)
		if err != nil {
			return fmt.Errorf("begin publication: %w", err)
		}
		p.tx = tx
	}
	return apply(p.tx)
}

func (p *publication) stageFile(dst string, write func(string) error) error {
	if p.dir != "" {
		return errors.New("повторная запись файла публикации")
	}
	parent := filepath.Dir(dst)
	if err := os.MkdirAll(parent, 0o750); err != nil {
		return err
	}
	dir, err := os.MkdirTemp(parent, ".ff-load-")
	if err != nil {
		return err
	}
	p.dir, p.dst = dir, dst
	return write(filepath.Join(dir, "next"))
}

func (p *publication) close(parent context.Context) {
	if p.tx != nil {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), 10*time.Second)
		defer cancel()
		_ = p.tx.Rollback(ctx)
	}
	if p.dir != "" {
		_ = os.RemoveAll(p.dir)
	}
}

// Ссылка сохраняет предыдущую выгрузку без копирования многогигабайтного файла.
func (p *publication) commit(ctx context.Context, published func(context.Context) bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	old := filepath.Join(p.dir, "previous")
	var exists bool
	if p.dir != "" {
		err := os.Link(p.dst, old)
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		exists = err == nil
		if err := os.Rename(filepath.Join(p.dir, "next"), p.dst); err != nil {
			return err
		}
	}
	commitCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	err := p.tx.Commit(commitCtx)
	if err == nil {
		return nil
	}
	// При потере соединения ответ на COMMIT мог не дойти.
	checkCtx, stop := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer stop()
	if published(checkCtx) {
		return nil
	}
	if p.dir != "" {
		var restoreErr error
		if exists {
			restoreErr = os.Rename(old, p.dst)
		} else {
			restoreErr = os.Remove(p.dst)
		}
		if restoreErr != nil {
			p.dir = "" // оставить резервную ссылку для ручного восстановления
			return errors.Join(err, fmt.Errorf("restore file: %w", restoreErr))
		}
	}
	return fmt.Errorf("commit publication: %w", err)
}
