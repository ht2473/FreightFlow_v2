package workspaces

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"freightflow/internal/identity"
	"freightflow/internal/platform/problem"
)

type Member struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
	Role string    `json:"role"`
}

type Publication struct {
	ID         uuid.UUID  `json:"id"`
	Kind       string     `json:"kind"`
	ResourceID uuid.UUID  `json:"resourceId"`
	Title      string     `json:"title"`
	Author     string     `json:"author"`
	CanRemove  bool       `json:"canRemove"`
	Format     string     `json:"format,omitempty"`
	ExpiresAt  *time.Time `json:"expiresAt,omitempty"`
}

type Thread struct {
	FacilityID uuid.UUID `json:"facilityId"`
	Name       string    `json:"name"`
	Count      int       `json:"count"`
	Latest     time.Time `json:"latest"`
}

type Details struct {
	Projects     []Project     `json:"projects"`
	Members      []Member      `json:"members"`
	Publications []Publication `json:"publications"`
	Threads      []Thread      `json:"threads"`
}

type Comment struct {
	ID        uuid.UUID  `json:"id"`
	Author    string     `json:"author"`
	AuthorID  uuid.UUID  `json:"authorId"`
	Body      string     `json:"body"`
	CreatedAt time.Time  `json:"createdAt"`
	EditedAt  *time.Time `json:"editedAt,omitempty"`
}
type Discussion struct {
	Name     string     `json:"name"`
	Active   bool       `json:"active"`
	Comments []Comment  `json:"comments"`
	Next     *uuid.UUID `json:"next,omitempty"`
}

const facilityName = `coalesce(nullif(f.name,''),nullif(f.address,''),'Объект '||left(f.id::text,8))`

func (s *Service) Details(ctx context.Context, p identity.Principal, space uuid.UUID) (*Details, error) {
	if !p.Has(identity.PermMapView) {
		return nil, problem.Forbidden
	}
	d := &Details{Publications: []Publication{}}
	rows, err := s.pool.Query(ctx, `SELECT u.id,u.name,m.role FROM team.member m JOIN core.app_user u ON u.id=m.user_id
 JOIN team.member me ON me.space_id=m.space_id WHERE m.space_id=$1 AND me.user_id=$2
 ORDER BY (m.role='owner') DESC, lower(u.name),u.id`, space, p.UserID)
	if err != nil {
		return nil, err
	}
	if d.Members, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Member]); err != nil {
		return nil, err
	}
	if len(d.Members) == 0 {
		return nil, problem.NotFound
	}

	rows, err = s.pool.Query(ctx, `SELECT pub.id,coalesce(sc.id,r.id),coalesce(sc.name,r.title),u.name,
 (pub.author_id=me.user_id OR me.role='owner'),coalesce(r.format,''),r.expires_at,r.template
 FROM team.publication pub
 JOIN team.member me ON pub.space_id=me.space_id
 JOIN core.app_user u ON u.id=pub.author_id AND u.status='active'
 LEFT JOIN scenario.scenario sc ON sc.id=pub.scenario_id AND sc.user_id=pub.author_id AND sc.status='done'
 LEFT JOIN report.report r ON r.id=pub.report_id AND r.user_id=pub.author_id AND r.status='done' AND r.expires_at>now()
 WHERE pub.space_id=$1 AND me.user_id=$2 AND (sc.id IS NOT NULL OR r.id IS NOT NULL)
 ORDER BY pub.created_at DESC`, space, p.UserID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var item Publication
		var template *string
		if err = rows.Scan(&item.ID, &item.ResourceID, &item.Title, &item.Author, &item.CanRemove, &item.Format, &item.ExpiresAt, &template); err != nil {
			return nil, err
		}
		if template == nil {
			if !p.Has(identity.PermScenariosManage) {
				continue
			}
			item.Kind = "scenario"
		} else {
			if !canReport(p, *template) {
				continue
			}
			item.Kind = "report"
		}
		d.Publications = append(d.Publications, item)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	rows, err = s.pool.Query(ctx, `SELECT f.id,`+facilityName+`,count(*),max(c.created_at)
 FROM team.comment c JOIN team.member me ON c.space_id=me.space_id JOIN infra.facility f ON f.id=c.facility_id
 WHERE c.space_id=$1 AND me.user_id=$2 GROUP BY f.id ORDER BY max(c.created_at) DESC`, space, p.UserID)
	if err != nil {
		return nil, err
	}
	d.Threads, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Thread])
	if err != nil {
		return nil, err
	}
	rows, err = s.pool.Query(ctx, "SELECT id,name,role,subscription FROM team.project_access WHERE space_id=$1 AND user_id=$2 ORDER BY lower(name),id", space, p.UserID)
	if err != nil {
		return nil, err
	}
	d.Projects, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Project])
	return d, err
}

func (s *Service) Discussion(ctx context.Context, p identity.Principal, space, facility uuid.UUID, before *uuid.UUID) (*Discussion, error) {
	if !p.Has(identity.PermMapView) {
		return nil, problem.Forbidden
	}
	var d Discussion
	err := s.pool.QueryRow(ctx, `SELECT `+facilityName+`,f.status='active' FROM infra.facility f
 JOIN team.member me ON me.space_id=$1 AND me.user_id=$2 WHERE f.id=$3`, space, p.UserID, facility).Scan(&d.Name, &d.Active)
	if err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `SELECT c.id,u.name,u.id,c.body,c.created_at,c.edited_at FROM team.comment c
 JOIN team.member me ON me.space_id=c.space_id JOIN core.app_user u ON u.id=c.author_id
 WHERE c.space_id=$1 AND me.user_id=$2 AND c.facility_id=$3 AND ($4::uuid IS NULL OR c.id<$4)
 ORDER BY c.id DESC LIMIT 51`, space, p.UserID, facility, before)
	if err != nil {
		return nil, err
	}
	d.Comments, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Comment])
	if len(d.Comments) > 50 {
		d.Comments = d.Comments[:50]
		d.Next = &d.Comments[49].ID
	}
	return &d, err
}

// ReportAccess повторно проверяет публикацию и права на шаблон при скачивании.
func (s *Service) ReportAccess(ctx context.Context, p identity.Principal, space, pub uuid.UUID) (uuid.UUID, uuid.UUID, error) {
	var authorID, id uuid.UUID
	var template string
	if !p.Has(identity.PermMapView) {
		return uuid.Nil, uuid.Nil, problem.Forbidden
	}
	err := s.pool.QueryRow(ctx, `SELECT r.user_id,r.id,r.template FROM team.publication pub
 JOIN team.member me ON pub.space_id=me.space_id
 JOIN core.app_user u ON u.id=pub.author_id AND u.status='active'
 JOIN report.report r ON pub.report_id=r.id AND pub.author_id=r.user_id
 WHERE pub.space_id=$1 AND me.user_id=$2 AND pub.id=$3 AND r.status='done' AND r.expires_at>now()`, space, p.UserID, pub).Scan(&authorID, &id, &template)
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	if !canReport(p, template) {
		return uuid.Nil, uuid.Nil, problem.Forbidden
	}
	return authorID, id, nil
}
