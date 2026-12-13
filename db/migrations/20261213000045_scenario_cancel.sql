-- +goose Up
SET LOCAL lock_timeout = '4s';
ALTER TABLE scenario.scenario ADD COLUMN job_id bigint,
    DROP CONSTRAINT scenario_status_chk,
    ADD CONSTRAINT scenario_status_chk CHECK (status IN ('queued','running','done','failed','cancelled'));

-- +goose Down
SET LOCAL lock_timeout = '4s';
UPDATE scenario.scenario SET status='failed', error='Расчёт отменён' WHERE status='cancelled';
ALTER TABLE scenario.scenario DROP COLUMN job_id,
    DROP CONSTRAINT scenario_status_chk,
    ADD CONSTRAINT scenario_status_chk CHECK (status IN ('queued','running','done','failed'));
