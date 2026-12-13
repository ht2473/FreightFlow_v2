-- +goose Up
SET LOCAL lock_timeout = '4s';
ALTER TABLE notify.notification ADD COLUMN archived_at timestamptz;

-- +goose Down
ALTER TABLE notify.notification DROP COLUMN archived_at;
