-- +goose Up
SET LOCAL lock_timeout='4s';
CREATE TABLE notify.facility_watch (
    user_id uuid NOT NULL REFERENCES core.app_user ON DELETE CASCADE,
    facility_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_id,facility_id)
);
CREATE INDEX watch_by_facility ON notify.facility_watch(facility_id);
ALTER TABLE notify.notification DROP CONSTRAINT notification_kind_chk;
ALTER TABLE notify.notification ADD CONSTRAINT notification_kind_chk
    CHECK (kind IN ('alert_created','alert_assigned','report_ready','report_failed','workspace','test','facility_changed'));

-- При загрузке запись уточняется несколько раз. Сравниваем окончательную версию с предыдущей.
-- +goose StatementBegin
CREATE FUNCTION notify.facility_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    before_state jsonb;
    after_state jsonb;
    fields text;
    heading text;
    event_id bigint;
BEGIN
    IF NOT EXISTS (SELECT FROM notify.facility_watch WHERE facility_id=NEW.facility_id) THEN
        RETURN NULL;
    END IF;
    SELECT state INTO after_state FROM infra.facility_revision
        WHERE facility_id=NEW.facility_id AND changed_at=NEW.changed_at;
    SELECT state INTO before_state FROM infra.facility_revision
        WHERE facility_id=NEW.facility_id AND changed_at<NEW.changed_at ORDER BY changed_at DESC LIMIT 1;
    IF after_state IS NOT DISTINCT FROM before_state THEN RETURN NULL; END IF;
    SELECT string_agg(DISTINCT label, ', ' ORDER BY label) INTO fields FROM (VALUES
        ('name','название'),('type','тип'),('address','адрес'),('status','статус'),
        ('lon','координаты'),('lat','координаты'),('district','район'),('area','площадь застройки'),
        ('floors','площадь этажей'),('levels','этажность'),('confidence','достоверность'),('source','источник')
    ) t(k,label) WHERE before_state->k IS DISTINCT FROM after_state->k;
    heading := CASE WHEN after_state IS NULL THEN 'Объект удалён' ELSE 'Изменения объекта' END
      || ': ' || coalesce(nullif(after_state->>'name',''),nullif(before_state->>'name',''),
                         after_state->>'address',before_state->>'address',NEW.facility_id::text);
    FOR event_id IN
      WITH posted AS (
        INSERT INTO notify.notification (id,user_id,kind,title,body,link)
        SELECT uuidv7(),w.user_id,'facility_changed',heading,
            CASE WHEN after_state IS NULL THEN 'Подписка завершена.'
                 ELSE 'Изменились данные: ' || coalesce(fields,'характеристики объекта') || '.' END,
            CASE WHEN after_state IS NOT NULL THEN '/facilities/'||w.facility_id END
        FROM notify.facility_watch w JOIN core.app_user u ON u.id=w.user_id
        WHERE w.facility_id=NEW.facility_id AND u.status='active'
          AND EXISTS (SELECT FROM core.user_role ur JOIN core.role_permission rp USING(role_code)
                      WHERE ur.user_id=w.user_id AND rp.permission='map.view')
        RETURNING id,user_id,title
      )
      INSERT INTO notify.outbox(type,payload) SELECT 'notification.created',
         jsonb_build_object('userId',user_id,'notificationId',id,'severity','info','title',title) FROM posted
      RETURNING id
    LOOP
      PERFORM pg_notify('ff_events',event_id::text);
    END LOOP;
    IF after_state IS NULL THEN DELETE FROM notify.facility_watch WHERE facility_id=NEW.facility_id; END IF;
    RETURN NULL;
END;
$$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER facility_watch_after_revision AFTER INSERT ON infra.facility_revision
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION notify.facility_change();

-- +goose Down
DROP TRIGGER facility_watch_after_revision ON infra.facility_revision;
DROP FUNCTION notify.facility_change();
DROP TABLE notify.facility_watch;
DELETE FROM notify.notification WHERE kind='facility_changed';
ALTER TABLE notify.notification DROP CONSTRAINT notification_kind_chk;
ALTER TABLE notify.notification ADD CONSTRAINT notification_kind_chk
    CHECK (kind IN ('alert_created','alert_assigned','report_ready','report_failed','workspace','test'));
