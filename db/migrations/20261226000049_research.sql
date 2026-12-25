-- +goose Up
SET LOCAL lock_timeout = '4s';
CREATE TABLE core.research_item (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES core.app_user(id) ON DELETE CASCADE,
 folder varchar(80) NOT NULL,
 kind text NOT NULL,
 title varchar(200) NOT NULL,
 href text NOT NULL,
 note varchar(1000) NOT NULL,
 passport varchar(4000) NOT NULL,
 updated timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX research_location ON core.research_item(owner_id,folder,md5(href));
CREATE TABLE core.mail_check (
 owner_id uuid PRIMARY KEY REFERENCES core.app_user(id) ON DELETE CASCADE,
 requested timestamptz NOT NULL DEFAULT now()
);
-- +goose Down
DROP TABLE core.mail_check;
DROP TABLE core.research_item;
