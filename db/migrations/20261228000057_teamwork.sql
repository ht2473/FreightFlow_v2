-- +goose Up
SET LOCAL lock_timeout='4s';

ALTER TABLE team.project_member ADD COLUMN section text NOT NULL DEFAULT '';

-- Файлы не попадают в выдачу доски и историю версий.
CREATE TABLE team.message_file (
    project_id uuid NOT NULL,
    card_id uuid NOT NULL,
    version integer NOT NULL DEFAULT 1 CHECK (version=1),
    filename text NOT NULL,
    body bytea NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 1048576),
    PRIMARY KEY (project_id,card_id),
    FOREIGN KEY (project_id,card_id,version) REFERENCES team.revision ON DELETE CASCADE
);

CREATE TABLE team.project_inbox (
    space_id uuid NOT NULL,
    user_id uuid NOT NULL,
    project_id uuid NOT NULL,
    card_id uuid NOT NULL,
    version integer NOT NULL DEFAULT 1 CHECK (version=1),
    PRIMARY KEY (user_id,project_id,card_id),
    FOREIGN KEY (space_id,user_id) REFERENCES team.member ON DELETE CASCADE,
    FOREIGN KEY (space_id,project_id) REFERENCES team.project(space_id,id) ON DELETE CASCADE,
    FOREIGN KEY (project_id,card_id,version) REFERENCES team.revision ON DELETE CASCADE
);
CREATE INDEX project_inbox_recent ON team.project_inbox (user_id,card_id DESC);

-- +goose Down
DROP TABLE team.project_inbox;
DROP TABLE team.message_file;
ALTER TABLE team.project_member DROP COLUMN section;
