-- +goose Up
SET LOCAL lock_timeout='4s';
CREATE TABLE infra.facility_gate (
    id uuid PRIMARY KEY,
    facility_id uuid NOT NULL REFERENCES infra.facility ON DELETE CASCADE,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
    point geometry(Point,4326) NOT NULL,
    instructions text NOT NULL CHECK (length(instructions)<=500),
    evidence text NOT NULL CHECK (length(btrim(evidence)) BETWEEN 1 AND 200),
    author_id uuid REFERENCES core.app_user ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    revoked_by uuid REFERENCES core.app_user ON DELETE SET NULL
);
CREATE UNIQUE INDEX active_gate_name ON infra.facility_gate (facility_id,lower(name)) WHERE revoked_at IS NULL;
CREATE INDEX facility_gate_recent ON infra.facility_gate(facility_id,created_at DESC);

-- +goose Down
DROP TABLE infra.facility_gate;
