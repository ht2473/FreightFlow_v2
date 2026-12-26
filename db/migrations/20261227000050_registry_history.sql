-- +goose Up
SET LOCAL lock_timeout = '4s';
CREATE TABLE infra.facility_revision (
    facility_id uuid NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
    state jsonb,
    PRIMARY KEY (facility_id, changed_at)
);
CREATE INDEX facility_revision_time ON infra.facility_revision(changed_at);

-- Сохраняем наблюдаемые характеристики. Пересчёт служебных дат не создаёт версию.
CREATE FUNCTION infra.facility_state(f infra.facility) RETURNS jsonb
LANGUAGE sql STABLE STRICT AS $$
 SELECT jsonb_build_object('name', f.name, 'type', f.type_code, 'status', f.status,
    'address', coalesce(nullif(f.official_address,''), f.address),
    'lon', ST_X(f.point), 'lat', ST_Y(f.point), 'district', f.district_id,
    'area', f.building_area_m2, 'floors', f.floor_area_m2, 'levels', f.levels,
    'source', f.source_code, 'confidence', f.confidence)
$$;

-- +goose StatementBegin
CREATE FUNCTION infra.track_facility() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v jsonb;
BEGIN
    IF TG_OP <> 'DELETE' THEN
        v := infra.facility_state(NEW);
        IF TG_OP = 'UPDATE' AND v = infra.facility_state(OLD) THEN
            RETURN NULL;
        END IF;
    END IF;
    -- Загрузка, обогащение и ручные поправки могут попасть в одну транзакцию.
    INSERT INTO infra.facility_revision(facility_id, state)
    VALUES (coalesce(NEW.id, OLD.id), v)
    ON CONFLICT (facility_id, changed_at) DO UPDATE SET state = excluded.state;
    RETURN NULL;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER facility_changes AFTER INSERT OR UPDATE OR DELETE ON infra.facility
FOR EACH ROW EXECUTE FUNCTION infra.track_facility();
INSERT INTO infra.facility_revision(facility_id, state)
SELECT id, infra.facility_state(f) FROM infra.facility f;

-- +goose Down
DROP TRIGGER facility_changes ON infra.facility;
DROP FUNCTION infra.track_facility();
DROP FUNCTION infra.facility_state(infra.facility);
DROP TABLE infra.facility_revision;
