-- +goose Up
SET LOCAL lock_timeout='4s';
CREATE SCHEMA team;

CREATE TABLE team.organization (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES core.app_user ON DELETE CASCADE,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX organization_owner_name ON team.organization (owner_id, lower(name));

CREATE TABLE team.space (
    id uuid PRIMARY KEY,
    organization_id uuid NOT NULL REFERENCES team.organization ON DELETE CASCADE,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX space_organization_name ON team.space (organization_id, lower(name));

-- Участие в одном пространстве не открывает остальные пространства организации.
CREATE TABLE team.member (
    space_id uuid NOT NULL REFERENCES team.space ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES core.app_user ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('owner','editor','reader')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (space_id,user_id)
);
CREATE UNIQUE INDEX space_owner ON team.member (space_id) WHERE role='owner';
CREATE INDEX member_spaces ON team.member (user_id, space_id);

-- Удаление участника одновременно отзывает все его публикации в этой группе.
CREATE TABLE team.publication (
    id uuid PRIMARY KEY,
    space_id uuid NOT NULL,
    author_id uuid NOT NULL,
    scenario_id uuid REFERENCES scenario.scenario ON DELETE CASCADE,
    report_id uuid REFERENCES report.report ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (space_id,author_id) REFERENCES team.member ON DELETE CASCADE,
    CHECK (num_nonnulls(scenario_id,report_id)=1),
    UNIQUE (scenario_id,space_id),
    UNIQUE (report_id,space_id)
);
CREATE INDEX publications_in_space ON team.publication (space_id,author_id);

CREATE TABLE team.comment (
    id uuid PRIMARY KEY,
    space_id uuid NOT NULL REFERENCES team.space ON DELETE CASCADE,
    facility_id uuid NOT NULL REFERENCES infra.facility ON DELETE CASCADE,
    author_id uuid NOT NULL REFERENCES core.app_user ON DELETE CASCADE,
    body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
    created_at timestamptz NOT NULL DEFAULT now(),
    edited_at timestamptz
);
CREATE INDEX discussion_history ON team.comment (space_id,facility_id,id DESC);
CREATE INDEX discussion_facility ON team.comment (facility_id);

-- +goose Down
DROP TABLE team.comment;
DROP TABLE team.publication;
DROP TABLE team.member;
DROP TABLE team.space;
DROP TABLE team.organization;
DROP SCHEMA team;
