-- +goose Up
SET LOCAL lock_timeout='4s';
ALTER TABLE notify.notification DROP CONSTRAINT notification_kind_chk;
ALTER TABLE notify.notification ADD CONSTRAINT notification_kind_chk
    CHECK (kind IN ('alert_created', 'alert_assigned', 'report_ready', 'report_failed', 'workspace', 'test'));

CREATE TABLE team.project (
    id uuid PRIMARY KEY,
    space_id uuid NOT NULL REFERENCES team.space ON DELETE CASCADE,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
    UNIQUE (space_id,id)
);
CREATE UNIQUE INDEX project_names ON team.project (space_id,lower(name));

-- Уход из пространства отзывает и индивидуальные настройки проекта.
CREATE TABLE team.project_member (
    space_id uuid NOT NULL,
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    access text NOT NULL DEFAULT 'inherit' CHECK (access IN ('inherit','reader','none')),
    subscription text NOT NULL DEFAULT 'direct' CHECK (subscription IN ('direct','all','off')),
    seen_at timestamptz,
    PRIMARY KEY (project_id,user_id),
    FOREIGN KEY (space_id,user_id) REFERENCES team.member ON DELETE CASCADE,
    FOREIGN KEY (space_id,project_id) REFERENCES team.project(space_id,id) ON DELETE CASCADE
);

-- Текущая версия — последняя запись карточки. Восстановление добавляет ещё одну запись.
CREATE TABLE team.revision (
    project_id uuid NOT NULL REFERENCES team.project ON DELETE CASCADE,
    card_id uuid NOT NULL,
    version integer NOT NULL CHECK (version>0),
    author_id uuid REFERENCES core.app_user ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    action text NOT NULL CHECK (action IN ('create','edit','restore','approve','reject','archive')),
    reason text NOT NULL DEFAULT '',
    payload jsonb NOT NULL,
    PRIMARY KEY (project_id,card_id,version)
);
CREATE INDEX recent_changes ON team.revision (project_id,created_at DESC);

CREATE VIEW team.project_access AS
SELECT p.id,p.space_id,p.name,m.user_id,
       CASE WHEN m.role='owner' THEN 'owner'
            WHEN a.access='reader' THEN 'reader' ELSE m.role END AS role,
       coalesce(a.access,'inherit') AS access, coalesce(a.subscription,'direct') AS subscription,
       coalesce(a.seen_at>now()-interval '65 seconds',false) AS online
FROM team.project p
JOIN team.member m ON m.space_id=p.space_id
LEFT JOIN team.project_member a ON a.project_id=p.id AND a.user_id=m.user_id
WHERE a.access IS DISTINCT FROM 'none' OR m.role='owner';

-- +goose Down
DROP VIEW team.project_access;
DROP TABLE team.revision;
DROP TABLE team.project_member;
DROP TABLE team.project;
DELETE FROM notify.notification WHERE kind='workspace';
ALTER TABLE notify.notification DROP CONSTRAINT notification_kind_chk;
ALTER TABLE notify.notification ADD CONSTRAINT notification_kind_chk
    CHECK (kind IN ('alert_created', 'alert_assigned', 'report_ready', 'report_failed', 'test'));
