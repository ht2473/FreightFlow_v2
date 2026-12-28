-- +goose Up
SET LOCAL lock_timeout='4s';
CREATE TABLE team.fleet_hook (
 webhook_id uuid NOT NULL REFERENCES notify.webhook ON DELETE CASCADE,
 space_id uuid NOT NULL,
 user_id uuid NOT NULL,
 PRIMARY KEY (webhook_id,space_id),
 FOREIGN KEY (space_id,user_id) REFERENCES team.member ON DELETE CASCADE
);
CREATE INDEX fleet_hook_space ON team.fleet_hook(space_id);
-- +goose Down
DROP TABLE team.fleet_hook;
