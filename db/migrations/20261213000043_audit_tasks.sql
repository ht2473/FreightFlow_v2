-- +goose Up
-- Результаты фоновых задач сохраняются вместе со сменой состояния, даже после удаления
-- временного файла. Тексты ошибок, адреса и содержимое заданий в журнал не передаются.
-- +goose StatementBegin
CREATE FUNCTION core.audit_task_status() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    category text := TG_ARGV[0];
    actor uuid;
    started timestamptz;
    info jsonb := jsonb_build_object('status', NEW.status);
BEGIN
    IF category = 'data' THEN
        actor := NEW.started_by;
        started := NEW.started_at;
        info := info || jsonb_build_object('source', NEW.source_code);
    ELSIF category = 'delivery' THEN
        info := info || jsonb_build_object('channel',NEW.channel, 'attempts',NEW.attempts,'responseCode',NEW.response_code);
    ELSE
        actor := NEW.user_id;
        IF category = 'scenario' THEN
            started := NEW.started_at;
            info := info || jsonb_build_object('phase',NEW.progress->>'stage');
        ELSE
            started := NEW.created_at;
            info := info || jsonb_build_object('format',NEW.format,'bytes',NEW.file_size);
            IF category = 'report' THEN
                info := info || jsonb_build_object('template',NEW.template);
            END IF;
        END IF;
    END IF;
    IF category <> 'delivery' AND started IS NOT NULL AND NEW.status NOT IN ('running','queued') THEN
        info := info || jsonb_build_object('durationMs', round(extract(epoch from (NEW.finished_at-started))*1000));
    END IF;
    INSERT INTO core.audit_log (id, actor_id, actor_label, action, entity_type, entity_id, details)
    VALUES (uuidv7(), actor, coalesce((SELECT name FROM core.app_user WHERE id=actor),'Система'),
        category || '.' || NEW.status, CASE WHEN category='data' THEN 'run' ELSE category END,
        NEW.id::text, jsonb_strip_nulls(info));
    RETURN NEW;
END $$;
-- +goose StatementEnd

CREATE TRIGGER audit_status AFTER UPDATE OF status ON scenario.scenario
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION core.audit_task_status('scenario');
CREATE TRIGGER audit_status AFTER UPDATE OF status ON report.report
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION core.audit_task_status('report');
CREATE TRIGGER audit_status AFTER UPDATE OF status ON report.export
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION core.audit_task_status('export');
CREATE TRIGGER audit_status AFTER UPDATE OF status ON ingest.run
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION core.audit_task_status('data');
CREATE TRIGGER audit_status AFTER UPDATE OF status ON notify.delivery
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status='failed') EXECUTE FUNCTION core.audit_task_status('delivery');

-- +goose Down
DROP TRIGGER audit_status ON notify.delivery;
DROP TRIGGER audit_status ON ingest.run;
DROP TRIGGER audit_status ON report.export;
DROP TRIGGER audit_status ON report.report;
DROP TRIGGER audit_status ON scenario.scenario;
DROP FUNCTION core.audit_task_status();
