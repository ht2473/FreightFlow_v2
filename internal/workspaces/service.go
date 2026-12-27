// Package workspaces управляет доступом к материалам и обсуждениям рабочих групп.
package workspaces

import (
	"context"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"freightflow/internal/identity"
	"freightflow/internal/notify"
	"freightflow/internal/platform/db"
	"freightflow/internal/platform/ids"
	"freightflow/internal/platform/problem"
	"freightflow/internal/report"
)

type Service struct {
	pool  *pgxpool.Pool
	audit *identity.Service
}

func New(pool *pgxpool.Pool, audit *identity.Service) *Service {
	return &Service{pool: pool, audit: audit}
}

const (
	owner  = "owner"
	editor = "editor"
	reader = "reader"
)

type Space struct {
	ID             uuid.UUID `json:"id"`
	OrganizationID uuid.UUID `json:"organizationId"`
	Organization   string    `json:"organization"`
	Name           string    `json:"name"`
	Role           string    `json:"role"`
	Owner          string    `json:"owner"`
}

func clean(s string, n int) (string, error) {
	s = strings.TrimSpace(s)
	if s == "" || strings.ContainsRune(s, 0) || utf8.RuneCountInString(s) > n {
		return "", problem.BadRequest.WithDetail("Проверьте длину и содержимое поля.")
	}
	return s, nil
}

func (s *Service) List(ctx context.Context, user uuid.UUID) ([]Space, error) {
	rows, err := s.pool.Query(ctx, `SELECT w.id,o.id,o.name,w.name,m.role,u.name FROM team.member m
 JOIN team.space w ON w.id=m.space_id JOIN team.organization o ON o.id=w.organization_id
 JOIN core.app_user u ON u.id=o.owner_id WHERE m.user_id=$1 ORDER BY lower(o.name),o.id,lower(w.name)`, user)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Space])
}

// Command — одно изменение в пространстве. ID целевого ресурса берём из пути.
type Command struct {
	Project        ProjectCommand `json:"project"`
	Action         string         `json:"-"`
	Space          uuid.UUID      `json:"-"`
	Target         uuid.UUID      `json:"-"`
	OrganizationID uuid.UUID      `json:"organizationId"`
	Organization   string         `json:"organization"`
	Name           string         `json:"name"`
	Email          string         `json:"email"`
	Role           string         `json:"role"`
	Body           string         `json:"body"`
}

func (s *Service) Apply(ctx context.Context, p identity.Principal, c Command) (uuid.UUID, error) {
	if !p.Has(identity.PermMapView) || p.TokenID != nil || p.ReadOnly {
		return uuid.Nil, problem.Forbidden
	}
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		if c.Action == "create" {
			err = c.create(ctx, tx, p.UserID)
		} else {
			var role string
			// Одна блокировка на пространство исключает гонку публикации с отзывом доступа.
			err = tx.QueryRow(ctx, `SELECT m.role,w.organization_id FROM team.space w JOIN team.member m ON w.id=m.space_id WHERE w.id=$1 AND m.user_id=$2 FOR UPDATE OF w,m`, c.Space, p.UserID).Scan(&role, &c.OrganizationID)
			if err == nil {
				err = c.apply(ctx, tx, p, role)
			}
		}
		if err != nil {
			return err
		}
		if c.Action == "project" && c.Project.Op == "visit" {
			return nil
		}
		details := map[string]any{"organizationId": c.OrganizationID}
		if c.Action == "project" {
			details["op"] = c.Project.Op
		}
		if c.Target != uuid.Nil {
			details["targetId"] = c.Target
		}
		if c.Action == "add_member" || c.Action == "change_role" {
			details["role"] = c.Role
		}
		return s.audit.AuditTx(ctx, tx, &p, identity.AuditEntry{Action: "workspace." + c.Action, EntityType: "workspace", EntityID: c.Space.String(), Details: details})
	})
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return uuid.Nil, problem.Conflict.WithDetail("Такая запись уже существует. Проверьте название, список участников или публикации.")
	}
	if errors.Is(err, pgx.ErrNoRows) || errors.As(err, &pgErr) && pgErr.Code == "23503" {
		return uuid.Nil, problem.NotFound.WithDetail("Запись не найдена или доступ к ней закрыт.")
	}
	return c.Space, err
}

func (c *Command) create(ctx context.Context, tx pgx.Tx, user uuid.UUID) error {
	name, err := clean(c.Name, 100)
	if err != nil {
		return err
	}
	if c.OrganizationID == uuid.Nil {
		org, err := clean(c.Organization, 100)
		if err != nil {
			return err
		}
		c.OrganizationID = ids.New()
		if _, err = tx.Exec(ctx, `INSERT INTO team.organization (id,owner_id,name) VALUES($1,$2,$3)`, c.OrganizationID, user, org); err != nil {
			return err
		}
	} else {
		var ok bool
		if err = tx.QueryRow(ctx, `SELECT true FROM team.organization WHERE id=$1 AND owner_id=$2 FOR UPDATE`, c.OrganizationID, user).Scan(&ok); err != nil {
			return err
		}
	}
	c.Space = ids.New()
	if _, err = tx.Exec(ctx, `INSERT INTO team.space (id,organization_id,name) VALUES($1,$2,$3)`, c.Space, c.OrganizationID, name); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO team.member (space_id,user_id,role) VALUES($1,$2,'owner')`, c.Space, user)
	return err
}

func changed(tag pgconn.CommandTag, err error) error {
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return pgx.ErrNoRows
	}
	return nil
}

func (c *Command) apply(ctx context.Context, tx pgx.Tx, p identity.Principal, role string) error {
	isOwner := role == owner
	switch c.Action {
	case "create_project":
		if role == reader {
			return problem.Forbidden
		}
		name, err := clean(c.Name, 100)
		if err != nil {
			return err
		}
		c.Target = ids.New()
		return changed(tx.Exec(ctx, "INSERT INTO team.project(id,space_id,name) VALUES($1,$2,$3)", c.Target, c.Space, name))
	case "project":
		return c.project(ctx, tx, p)
	case "rename", "rename_org":
		if !isOwner {
			return problem.Forbidden
		}
		name, err := clean(c.Name, 100)
		if err != nil {
			return err
		}
		if c.Action == "rename_org" {
			return changed(tx.Exec(ctx, `UPDATE team.organization SET name=$2 WHERE id=$1 AND owner_id=$3`, c.OrganizationID, name, p.UserID))
		}
		return changed(tx.Exec(ctx, `UPDATE team.space SET name=$2 WHERE id=$1`, c.Space, name))

	case "delete":
		if !isOwner {
			return problem.Forbidden
		}
		// Удаляем организацию только вместе с её последним пространством.
		var id uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT id FROM team.organization WHERE id=$1 AND owner_id=$2 FOR UPDATE`, c.OrganizationID, p.UserID).Scan(&id); err != nil {
			return err
		}
		if err := changed(tx.Exec(ctx, `DELETE FROM team.space WHERE id=$1`, c.Space)); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `DELETE FROM team.organization WHERE id=$1 AND NOT EXISTS(SELECT FROM team.space WHERE organization_id=$1)`, id)
		return err

	case "add_member", "change_role":
		if !isOwner {
			return problem.Forbidden
		}
		if c.Role != editor && c.Role != reader {
			return problem.BadRequest.WithDetail("Выберите редактора или читателя.")
		}
		if c.Action == "add_member" {
			email, err := clean(c.Email, 254)
			if err != nil {
				return err
			}
			err = tx.QueryRow(ctx, `INSERT INTO team.member(space_id,user_id,role)
 SELECT $1,id,$3 FROM core.app_user WHERE email=lower($2) AND status='active'
 RETURNING user_id`, c.Space, email, c.Role).Scan(&c.Target)
			if errors.Is(err, pgx.ErrNoRows) {
				return problem.BadRequest.WithDetail("Активной учётной записи с таким адресом нет. Проверьте адрес у участника.")
			}
			if err != nil {
				return err
			}
			var driverOnly bool
			if err = tx.QueryRow(ctx, `SELECT coalesce(bool_or(p.permission='fleet.drive') AND NOT bool_or(p.permission='map.view'),false)
 FROM core.user_role r JOIN core.role_permission p USING(role_code) WHERE r.user_id=$1`, c.Target).Scan(&driverOnly); err != nil {
				return err
			}
			if driverOnly {
				return notify.Post(ctx, tx, c.Target, "workspace", "info", "Вас добавили в команду водителей", "", "/driver")
			}
			return notify.Post(ctx, tx, c.Target, "workspace", "info", "Вас добавили в рабочее пространство", "", "/workspaces?space="+c.Space.String())
		}
		if c.Role == reader {
			if _, err := tx.Exec(ctx, `DELETE FROM team.publication WHERE space_id=$1 AND author_id=$2 AND author_id<>$3`, c.Space, c.Target, p.UserID); err != nil {
				return err
			}
		}
		return changed(tx.Exec(ctx, `UPDATE team.member SET role=$3 WHERE space_id=$1 AND user_id=$2 AND role<>'owner'`, c.Space, c.Target, c.Role))

	case "remove_member":
		if !isOwner && p.UserID != c.Target {
			return problem.Forbidden
		}
		if p.UserID == c.Target && isOwner {
			return problem.Forbidden
		}
		if err := changed(tx.Exec(ctx, `DELETE FROM team.member WHERE space_id=$1 AND user_id=$2 AND role<>'owner'`, c.Space, c.Target)); err != nil {
			return err
		}
		return revokeAssignments(ctx, tx, c.Space, c.Target)

	case "unpublish":
		return changed(tx.Exec(ctx, `DELETE FROM team.publication WHERE space_id=$1 AND id=$2 AND (author_id=$3 OR $4)`, c.Space, c.Target, p.UserID, isOwner))
	case "delete_comment":
		return changed(tx.Exec(ctx, `DELETE FROM team.comment WHERE space_id=$1 AND id=$2 AND (author_id=$3 OR $4)`, c.Space, c.Target, p.UserID, isOwner))
	}
	if role != editor && !isOwner {
		return problem.Forbidden
	}
	switch c.Action {
	case "share_scenario":
		if !p.Has(identity.PermScenariosManage) {
			return problem.Forbidden
		}
		return changed(tx.Exec(ctx, `INSERT INTO team.publication(id,space_id,author_id,scenario_id)
 SELECT $1,$2,user_id,id FROM scenario.scenario WHERE id=$3 AND user_id=$4 AND status='done'`, ids.New(), c.Space, c.Target, p.UserID))
	case "share_report":
		var template string
		if err := tx.QueryRow(ctx, `SELECT template FROM report.report WHERE id=$1 AND user_id=$2 AND expires_at>now() AND status='done' FOR SHARE`, c.Target, p.UserID).Scan(&template); err != nil {
			return err
		}
		if !canReport(p, template) {
			return problem.Forbidden
		}
		return changed(tx.Exec(ctx, `INSERT INTO team.publication(id,space_id,author_id,report_id) VALUES ($1,$2,$3,$4)`, ids.New(), c.Space, p.UserID, c.Target))
	case "comment", "edit_comment":
		body, err := clean(c.Body, 2000)
		if err != nil {
			return err
		}
		if c.Action == "comment" {
			return changed(tx.Exec(ctx, `INSERT INTO team.comment (id,space_id,author_id,facility_id,body) SELECT $1,$2,$3,id,$5 FROM infra.facility WHERE id=$4 AND status='active'`, ids.New(), c.Space, p.UserID, c.Target, body))
		}
		return changed(tx.Exec(ctx, `UPDATE team.comment SET body=$4,edited_at=now() WHERE space_id=$1 AND id=$2 AND author_id=$3`, c.Space, c.Target, p.UserID, body))
	}
	return problem.BadRequest
}

// Повторное приглашение в команду не восстанавливает старые задания и очередь отметок.
// У завершённых рейсов сохраняем автора доставки для истории диспетчера.
func revokeAssignments(ctx context.Context, tx pgx.Tx, space, user uuid.UUID) error {
	_, err := tx.Exec(ctx, `WITH revoked AS (
 UPDATE team.dispatch d SET manifest=jsonb_set(manifest,'{trips}',(
   SELECT jsonb_agg(CASE WHEN t->>'driverId'=$2 THEN
     CASE WHEN t ? 'finished' THEN t - 'assignment' - 'position'
     ELSE t - 'driverId' - 'assignment' - 'position' END
     ELSE t END ORDER BY n)
   FROM jsonb_array_elements(d.manifest->'trips') WITH ORDINALITY AS trips(t,n)
 ))
 WHERE d.space_id=$1 AND d.manifest @> jsonb_build_object('trips',jsonb_build_array(jsonb_build_object('driverId',$2::text)))
 RETURNING 1
)
UPDATE team.fleet SET revision=revision+1 WHERE space_id=$1 AND EXISTS(SELECT FROM revoked)`, space, user.String())
	return err
}

func canReport(p identity.Principal, template string) bool {
	t, ok := report.TemplateByCode(template)
	return ok && p.Has(identity.PermReportsView) && p.Has(t.Permission)
}
