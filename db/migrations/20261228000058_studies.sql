-- +goose Up
SET LOCAL lock_timeout='4s';
CREATE TABLE core.study (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES core.app_user(id) ON DELETE CASCADE,
  title varchar(100) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  snapshot jsonb NOT NULL,
  share_id uuid UNIQUE,
  expires_at timestamptz,
  CHECK ((share_id IS NULL) = (expires_at IS NULL))
);
CREATE INDEX study_library ON core.study(owner_id,created_at DESC);
-- +goose Down
DROP TABLE core.study;
