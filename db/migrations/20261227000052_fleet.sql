-- +goose Up
SET LOCAL lock_timeout='4s';

-- Версия пространства общая для автопарка и всех смен. Диспетчер не сможет
-- отправить машину, пока другой пользователь выводит её из эксплуатации.
CREATE TABLE team.fleet (
    space_id uuid PRIMARY KEY REFERENCES team.space ON DELETE CASCADE,
    revision bigint NOT NULL CHECK (revision > 0),
    vehicles jsonb NOT NULL CHECK (jsonb_typeof(vehicles) = 'array')
);

CREATE TABLE team.dispatch (
    space_id uuid NOT NULL REFERENCES team.fleet ON DELETE CASCADE,
    service_date date NOT NULL,
    manifest jsonb NOT NULL,
    PRIMARY KEY (space_id, service_date)
);
CREATE INDEX dispatch_in_progress ON team.dispatch USING gin (manifest jsonb_path_ops);

-- +goose Down
DROP TABLE team.dispatch;
DROP TABLE team.fleet;
