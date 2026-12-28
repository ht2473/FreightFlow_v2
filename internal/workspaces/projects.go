package workspaces

import (
	"context"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"freightflow/internal/identity"
	"freightflow/internal/notify"
	"freightflow/internal/platform/ids"
	"freightflow/internal/platform/problem"
)

type Project struct {
	ID           uuid.UUID `json:"id"`
	Name         string    `json:"name"`
	Role         string    `json:"role"`
	Subscription string    `json:"subscription"`
}

type Participant struct {
	ID      uuid.UUID `json:"id"`
	Access  string    `json:"access"`
	Online  bool      `json:"online"`
	Section string    `json:"section,omitempty"`
}

type Board struct {
	Sequence  int           `json:"sequence"`
	Unchanged bool          `json:"unchanged,omitempty"`
	Project   Project       `json:"project"`
	Members   []Participant `json:"members"`
	Cards     []Revision    `json:"cards"`
	Activity  []Activity    `json:"activity"`
	Fleet     *ShiftList    `json:"fleet,omitempty"`
}

type Card struct {
	Kind          string      `json:"kind"`
	Title         string      `json:"title"`
	Body          string      `json:"body"`
	Status        string      `json:"status"`
	Priority      string      `json:"priority"`
	Due           string      `json:"due"`
	Assignee      *uuid.UUID  `json:"assignee,omitempty"`
	Link          string      `json:"link"`
	Publication   *uuid.UUID  `json:"publication,omitempty"`
	Parent        *uuid.UUID  `json:"parent,omitempty"`
	Mention       *uuid.UUID  `json:"mention,omitempty"`
	Mentions      []uuid.UUID `json:"mentions,omitempty"`
	Reviewer      *uuid.UUID  `json:"reviewer,omitempty"`
	Shift         string      `json:"shift,omitempty"`
	FleetRevision int64       `json:"fleetRevision,omitempty"`
	Attachment    *FileInfo   `json:"attachment,omitempty"`
}

type Activity struct {
	ID      uuid.UUID `json:"id"`
	Version int       `json:"version"`
	Author  string    `json:"author"`
	Time    time.Time `json:"time"`
	Action  string    `json:"action"`
	Reason  string    `json:"reason"`
}
type Revision struct {
	Activity
	Card Card `json:"card"`
}

type ProjectCommand struct {
	Op      string    `json:"op"`
	ID      uuid.UUID `json:"id"`
	Version int       `json:"version"`
	Restore int       `json:"restore"`
	Value   string    `json:"value"`
	Card    Card      `json:"card"`
	Upload  *Upload   `json:"upload,omitempty"`
}

const (
	activityFields = "r.card_id,r.version,coalesce(u.name,'Удалённый участник'),r.created_at,r.action,r.reason"
	revisions      = ` FROM team.revision r
 JOIN team.project_access a ON a.id=r.project_id
 LEFT JOIN core.app_user u ON u.id=r.author_id
 WHERE a.space_id=$1 AND r.project_id=$2 AND a.user_id=$3 `
)

func (s *Service) Board(ctx context.Context, p identity.Principal, space, project, card uuid.UUID) (*Board, error) {
	return s.board(ctx, p, space, project, card, -1)
}

func (s *Service) BoardSince(ctx context.Context, p identity.Principal, space, project uuid.UUID, since int) (*Board, error) {
	return s.board(ctx, p, space, project, uuid.Nil, since)
}

func (s *Service) board(ctx context.Context, p identity.Principal, space, project, card uuid.UUID, since int) (*Board, error) {
	if !p.Has(identity.PermMapView) || p.TokenID != nil || p.ReadOnly {
		return nil, problem.Forbidden
	}
	var b Board
	err := s.pool.QueryRow(ctx, `SELECT id,name,role,subscription,(SELECT count(*) FROM team.revision r WHERE r.project_id=$2) FROM team.project_access WHERE space_id=$1 AND id=$2 AND user_id=$3`, space, project, p.UserID).Scan(&b.Project.ID, &b.Project.Name, &b.Project.Role, &b.Project.Subscription, &b.Sequence)
	if err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `SELECT p.user_id,p.access,p.online,CASE WHEN p.online THEN coalesce(m.section,'') ELSE '' END
 FROM team.project_access p JOIN team.project_access me ON p.id=me.id
 LEFT JOIN team.project_member m ON m.project_id=p.id AND m.user_id=p.user_id
 WHERE p.space_id=$1 AND p.id=$2 AND me.user_id=$3`, space, project, p.UserID)
	if err != nil {
		return nil, err
	}
	if b.Members, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Participant]); err != nil {
		return nil, err
	}
	if p.Has(identity.PermFleetManage) && card == uuid.Nil {
		b.Fleet = &ShiftList{}
		err = s.pool.QueryRow(ctx, `SELECT coalesce(f.revision,0),ARRAY(
 SELECT to_char(d.service_date,'YYYY-MM-DD') FROM team.dispatch d WHERE d.space_id=a.space_id ORDER BY d.service_date DESC)
 FROM team.project_access a LEFT JOIN team.fleet f ON f.space_id=a.space_id
 WHERE a.space_id=$1 AND a.id=$2 AND a.user_id=$3`, space, project, p.UserID).Scan(&b.Fleet.Revision, &b.Fleet.Dates)
		if err != nil {
			return nil, err
		}
	}
	// Изменение карточки всегда добавляет ревизию. Роли и присутствие обновляются
	// независимо от доски, поэтому проверяем их при каждом опросе.
	if since == b.Sequence {
		b.Unchanged = true
		return &b, nil
	}
	if card == uuid.Nil {
		rows, err = s.pool.Query(ctx, `SELECT DISTINCT ON(r.card_id) r.card_id,r.version,
 CASE WHEN original.version IS NOT NULL THEN coalesce(sender.name,'Удалённый участник') ELSE coalesce(u.name,'Удалённый участник') END,
 coalesce(original.created_at,r.created_at),r.action,r.reason,r.payload
 FROM team.revision r JOIN team.project_access a ON a.id=r.project_id
 LEFT JOIN core.app_user u ON u.id=r.author_id
 LEFT JOIN team.revision original ON r.version>1 AND r.payload->>'kind'='message' AND original.project_id=r.project_id
    AND original.card_id=r.card_id AND original.version=1
 LEFT JOIN core.app_user sender ON sender.id=original.author_id
 WHERE a.space_id=$1 AND r.project_id=$2 AND a.user_id=$3 ORDER BY r.card_id DESC,r.version DESC`, space, project, p.UserID)
	} else {
		rows, err = s.pool.Query(ctx, "SELECT "+activityFields+",r.payload"+revisions+" AND r.card_id=$4 ORDER BY r.version DESC", space, project, p.UserID, card)
	}
	if err != nil {
		return nil, err
	}
	b.Cards, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Revision])
	if err != nil {
		return nil, err
	}
	rows, err = s.pool.Query(ctx, "SELECT "+activityFields+revisions+" ORDER BY r.created_at DESC LIMIT 50", space, project, p.UserID)
	if err != nil {
		return nil, err
	}
	b.Activity, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Activity])
	return &b, err
}

func (c *Command) project(ctx context.Context, tx pgx.Tx, p identity.Principal) error {
	var role string
	if err := tx.QueryRow(ctx, `SELECT role FROM team.project_access WHERE id=$1 AND space_id=$2 AND user_id=$3`, c.Target, c.Space, p.UserID).Scan(&role); err != nil {
		return err
	}
	op := c.Project
	if op.Upload != nil && (op.Op != "create" || op.Card.Kind != "message") {
		return problem.BadRequest
	}
	switch op.Op {
	case "rename", "delete":
		if role != owner {
			return problem.Forbidden
		}
		if op.Op == "delete" {
			return changed(tx.Exec(ctx, "DELETE FROM team.project WHERE id=$1 AND space_id=$2", c.Target, c.Space))
		}
		name, err := clean(op.Value, 100)
		if err != nil {
			return err
		}
		return changed(tx.Exec(ctx, "UPDATE team.project SET name=$3 WHERE id=$1 AND space_id=$2", c.Target, c.Space, name))
	case "visit":
		switch op.Value {
		case "", "tasks", "calendar", "materials", "team", "chat", "activity", "archive":
		default:
			return problem.BadRequest
		}
		_, err := tx.Exec(ctx, `INSERT INTO team.project_member(space_id,project_id,user_id,seen_at,section)
    VALUES($1,$2,$3,now(),$4) ON CONFLICT(project_id,user_id) DO UPDATE SET seen_at=now(),section=excluded.section
    WHERE team.project_member.section<>excluded.section OR team.project_member.seen_at IS NULL OR team.project_member.seen_at<now()-interval '15 seconds'`, c.Space, c.Target, p.UserID, op.Value)
		return err
	case "read":
		_, err := tx.Exec(ctx, `DELETE FROM team.project_inbox WHERE user_id=$1 AND project_id=$2 AND card_id=$3`, p.UserID, c.Target, op.ID)
		return err
	case "subscribe":
		if op.Value != "all" && op.Value != "direct" && op.Value != "off" {
			return problem.BadRequest
		}
		return changed(tx.Exec(ctx, `INSERT INTO team.project_member(space_id,project_id,user_id,subscription)
    VALUES($1,$2,$3,$4) ON CONFLICT(project_id,user_id) DO UPDATE SET subscription=excluded.subscription`, c.Space, c.Target, p.UserID, op.Value))
	case "access":
		if role != owner || op.ID == p.UserID {
			return problem.Forbidden
		}
		if op.Value != "inherit" && op.Value != "reader" && op.Value != "none" {
			return problem.BadRequest
		}
		return changed(tx.Exec(ctx, `INSERT INTO team.project_member(space_id,project_id,user_id,access)
    VALUES($1,$2,$3,$4) ON CONFLICT(project_id,user_id) DO UPDATE SET access=excluded.access`, c.Space, c.Target, op.ID, op.Value))
	}
	if role == reader {
		return problem.Forbidden
	}
	if op.Op == "remove_attachment" {
		return c.removeAttachment(ctx, tx, p.UserID, role)
	}
	return c.writeRevision(ctx, tx, p, role)
}

func (c *Command) writeRevision(ctx context.Context, tx pgx.Tx, p identity.Principal, role string) error {
	op := c.Project
	reason := ""
	card := op.Card
	if op.Op == "create" {
		if op.Version != 0 {
			return problem.BadRequest
		}
		op.ID = ids.New()
		var count int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM team.revision WHERE project_id=$1 AND version=1", c.Target).Scan(&count); err != nil {
			return err
		}
		if count >= 1000 {
			return problem.Conflict.WithDetail("В проекте уже 1 000 записей. Создайте новый проект.")
		}
	} else {
		var current Card
		var version int
		err := tx.QueryRow(ctx, "SELECT version,payload FROM team.revision WHERE project_id=$1 AND card_id=$2 ORDER BY version DESC LIMIT 1", c.Target, op.ID).Scan(&version, &current)
		if err != nil {
			return err
		}
		if version != op.Version {
			return problem.Conflict.WithDetail("Карточка уже изменилась. Сверьте её с новой версией. Ваш текст остался в форме.")
		}
		switch op.Op {
		case "edit":
			if card.Kind != current.Kind || current.Kind == "message" || current.Status == "archived" {
				return problem.BadRequest
			}
		case "restore":
			if current.Kind == "message" || op.Restore >= version {
				return problem.BadRequest
			}
			if err = tx.QueryRow(ctx, "SELECT payload FROM team.revision WHERE project_id=$1 AND card_id=$2 AND version=$3", c.Target, op.ID, op.Restore).Scan(&card); err != nil {
				return err
			}
			if card.Status == "archived" {
				return problem.BadRequest
			}
		case "approve", "reject":
			if role != owner && (current.Reviewer == nil || *current.Reviewer != p.UserID) {
				return problem.Forbidden
			}
			if current.Status != "review" {
				return problem.Conflict
			}
			card = current
			card.Status = "approved"
			if op.Op == "reject" {
				card.Status = "rejected"
			}
			reason = strings.TrimSpace(op.Value)
			if (reason == "" && op.Op == "reject") || utf8.RuneCountInString(reason) > 500 || strings.ContainsRune(reason, 0) {
				return problem.BadRequest
			}
		case "archive":
			if current.Kind == "message" || current.Status == "archived" {
				return problem.BadRequest
			}
			card = current
			card.Status = "archived"
		default:
			return problem.BadRequest
		}
	}
	if op.Op != "archive" {
		if err := card.validate(op.Op); err != nil {
			return err
		}
		if card.Shift != "" {
			if err := checkShift(ctx, tx, p, c.Space, op.Op, &card); err != nil {
				return err
			}
		}
		if card.Reviewer != nil && *card.Reviewer == p.UserID && op.Op != "approve" && op.Op != "reject" {
			return problem.BadRequest.WithDetail("Выберите другого участника для согласования.")
		}
		if card.Link != "" && strings.HasPrefix(card.Link, "/network?") && !p.Has(identity.PermRoutingUse) {
			return problem.Forbidden
		}
		if card.Publication != nil {
			var template *string
			err := tx.QueryRow(ctx, `SELECT r.template FROM team.publication pub
    JOIN core.app_user u ON u.id=pub.author_id AND u.status='active'
    LEFT JOIN report.report r ON r.id=pub.report_id AND r.status='done' AND r.expires_at>now()
    LEFT JOIN scenario.scenario s ON s.id=pub.scenario_id AND s.status='done'
    WHERE pub.space_id=$1 AND pub.id=$2 AND (r.id IS NOT NULL OR s.id IS NOT NULL)`, c.Space, card.Publication).Scan(&template)
			if err != nil {
				return err
			}
			if (template != nil && !canReport(p, *template)) || (template == nil && !p.Has(identity.PermScenariosManage)) {
				return problem.Forbidden
			}
		}
	}
	var parentAuthor *uuid.UUID
	if op.Op == "approve" || op.Op == "reject" {
		if err := tx.QueryRow(ctx, "SELECT author_id FROM team.revision WHERE project_id=$1 AND card_id=$2 AND version=$3", c.Target, op.ID, op.Version).Scan(&parentAuthor); err != nil {
			return err
		}
	}
	if card.Parent != nil {
		err := tx.QueryRow(ctx, `SELECT author_id FROM team.revision WHERE project_id=$1 AND card_id=$2 AND version=1`, c.Target, card.Parent).Scan(&parentAuthor)
		if err != nil {
			return err
		}
	}
	if op.Upload != nil {
		if err := op.Upload.normalize(); err != nil {
			return err
		}
		card.Attachment = &FileInfo{By: p.UserID, Name: op.Upload.Name, Size: len(op.Upload.Data)}
	}
	if err := changed(tx.Exec(ctx, `INSERT INTO team.revision(project_id,card_id,version,author_id,action,reason,payload)
 VALUES($1,$2,$3,$4,$5,$6,$7)`, c.Target, op.ID, op.Version+1, p.UserID, op.Op, reason, card)); err != nil {
		return err
	}
	if op.Upload != nil {
		if err := op.Upload.save(ctx, tx, c.Target, op.ID); err != nil {
			return err
		}
	}
	return c.notifyProject(ctx, tx, p.UserID, op.ID, card, parentAuthor)
}

func (c *Card) validate(action string) error {
	if utf8.RuneCountInString(c.Body) > 2000 || strings.ContainsRune(c.Body, 0) {
		return problem.BadRequest
	}
	c.Body = strings.TrimSpace(c.Body)
	if c.Kind == "message" {
		if c.Body == "" || action != "create" {
			return problem.BadRequest
		}
		if c.Mention != nil {
			c.Mentions = append(c.Mentions, *c.Mention)
		}
		if len(c.Mentions) > 10 {
			return problem.BadRequest
		}
		*c = Card{Kind: c.Kind, Body: c.Body, Parent: c.Parent, Mentions: c.Mentions}
		return nil
	}
	name, err := clean(c.Title, 140)
	if err != nil {
		return err
	}
	c.Title = name
	c.Parent = nil
	c.Mention = nil
	c.Mentions = nil
	c.Attachment = nil
	switch c.Kind {
	case "task":
		c.Shift, c.FleetRevision, c.Reviewer = "", 0, nil
		if c.Due != "" {
			if _, err = time.Parse(time.DateOnly, c.Due); err != nil {
				return problem.BadRequest
			}
		}
		if c.Priority != "high" && c.Priority != "normal" && c.Priority != "low" {
			return problem.BadRequest
		}
		if c.Status != "todo" && c.Status != "doing" && c.Status != "done" {
			return problem.BadRequest
		}
		c.Link = ""
		c.Publication = nil
	case "material":
		switch {
		case c.Shift != "":
			if c.Link != "" || c.Publication != nil {
				return problem.BadRequest
			}
		case (c.Link == "") == (c.Publication == nil):
			return problem.BadRequest
		default:
			c.FleetRevision = 0
		}
		if c.Link != "" && !validResource(c.Link) {
			return problem.BadRequest.WithDetail("Скопируйте ссылку с карты или из раздела маршрутов.")
		}
		c.Priority = ""
		c.Due = ""
		c.Assignee = nil
		// Изменённый или восстановленный материал требует повторного согласования.
		if action != "approve" && action != "reject" {
			c.Status = "review"
		}
	default:
		return problem.BadRequest
	}
	return nil
}

func validResource(link string) bool {
	if len(link) > 9000 || strings.ContainsAny(link, "\\\r\n\t") {
		return false
	}
	u, err := url.ParseRequestURI(link)
	if err != nil || u.Host != "" || u.Scheme != "" || u.RawPath != "" || u.RawQuery == "" {
		return false
	}
	switch u.Path {
	case "/cartography":
		return validAtlas(u.RawQuery)
	case "/map":
		return u.Query().Has("c") || u.Query().Has("l") || u.Query().Has("open") || u.Query().Has("pin")
	case "/network":
		return u.Query().Get("trip") != ""
	}
	return false
}

func (c *Command) notifyProject(ctx context.Context, tx pgx.Tx, author, id uuid.UUID, card Card, parent *uuid.UUID) error {
	type recipient struct {
		ID           uuid.UUID
		Role         string
		Subscription string
	}
	rows, err := tx.Query(ctx, `SELECT a.user_id,a.role,a.subscription FROM team.project_access a JOIN core.app_user u ON u.id=a.user_id
 WHERE a.id=$1 AND a.space_id=$2 AND u.status='active'
 AND NOT EXISTS (SELECT FROM core.user_role r JOIN core.role_permission p USING(role_code)
   WHERE r.user_id=u.id HAVING bool_or(p.permission='fleet.drive') AND NOT bool_or(p.permission='map.view'))`, c.Target, c.Space)
	if err != nil {
		return err
	}
	users, err := pgx.CollectRows(rows, pgx.RowToStructByPos[recipient])
	if err != nil {
		return err
	}
	valid := card.Status == "archived" || card.Assignee == nil
	reviewerOK := card.Status != "review" || card.Reviewer == nil
	mentioned := 0
	link := "/workspaces?space=" + c.Space.String() + "&project=" + c.Target.String()
	switch card.Kind {
	case "message":
		link += "&focus=chat&thread=" + id.String()
	case "material":
		link += "&focus=materials"
	}
	for _, u := range users {
		direct := false
		title := "Обновление в проекте"
		switch {
		case card.Status == "archived":
			title = "В архив проекта добавлена запись"
		case card.Assignee != nil && u.ID == *card.Assignee:
			if u.Role == reader {
				return problem.BadRequest.WithDetail("Задачу можно назначить только редактору или владельцу.")
			}
			title = "Изменения в вашей задаче"
			direct = true
			valid = true
		case slices.Contains(card.Mentions, u.ID):
			mentioned++
			title = "Вас упомянули в проекте"
			direct = true
		case parent != nil && u.ID == *parent:
			title = "Вам ответили в проекте"
			if card.Status == "approved" {
				title = "Ваш материал согласован"
			}
			if card.Status == "rejected" {
				title = "Материал вернули на доработку"
			}
			direct = true
		case card.Status == "review" && (u.Role == owner || card.Reviewer != nil && u.ID == *card.Reviewer):
			title = "Материал ждёт согласования"
			direct = true
			if card.Reviewer != nil && u.ID == *card.Reviewer && u.Role != reader {
				reviewerOK = true
			}
		}
		if u.ID != author && direct && card.Kind == "message" {
			if _, err = tx.Exec(ctx, `INSERT INTO team.project_inbox(space_id,project_id,user_id,card_id) VALUES($1,$2,$3,$4)`, c.Space, c.Target, u.ID, id); err != nil {
				return err
			}
		}
		if u.ID != author && (u.Subscription == "all" || direct && u.Subscription == "direct") {
			if err = notify.Post(ctx, tx, u.ID, "workspace", "info", title, "", link); err != nil {
				return err
			}
		}
	}
	if !valid || !reviewerOK || mentioned != len(card.Mentions) {
		return problem.BadRequest.WithDetail("Проверьте доступ участника к проекту.")
	}
	return nil
}

type Assignment struct {
	Space   uuid.UUID `json:"space"`
	Project uuid.UUID `json:"project"`
	Name    string    `json:"name"`
	Tasks   int       `json:"tasks"`
	Late    int       `json:"late"`
	Reviews int       `json:"reviews"`
}

func (s *Service) Agenda(ctx context.Context, p identity.Principal) ([]Assignment, error) {
	if !p.Has(identity.PermMapView) || p.TokenID != nil || p.ReadOnly {
		return nil, problem.Forbidden
	}
	// Сначала выбираем текущие версии. Фильтр по исполнителю до этого шага
	// вернул бы и задачи, уже переданные другому участнику.
	rows, err := s.pool.Query(ctx, `WITH latest AS (
  SELECT DISTINCT ON (r.project_id,r.card_id) r.project_id, r.payload, a.role, a.name, a.space_id
  FROM team.project_access a JOIN team.revision r ON r.project_id=a.id
  WHERE a.user_id=$1
  ORDER BY r.project_id DESC,r.card_id DESC,r.version DESC
 ), active AS (
  SELECT project_id,name,space_id,
   payload->>'kind'='task' AND payload->>'assignee'=($1::uuid)::text AND payload->>'status' IN ('todo','doing') AS assigned,
   nullif(payload->>'due','') < to_char(now() AT TIME ZONE 'Europe/Moscow','YYYY-MM-DD') AS late,
   payload->>'kind'='material' AND payload->>'status'='review' AND (role='owner' OR role='editor' AND payload->>'reviewer'=($1::uuid)::text) AS review
  FROM latest
 )
 SELECT space_id,project_id,name,count(*) FILTER (WHERE assigned),count(*) FILTER (WHERE assigned AND late),count(*) FILTER (WHERE review)
 FROM active WHERE assigned OR review GROUP BY space_id,project_id,name ORDER BY 5 DESC,6 DESC,4 DESC,name,project_id`, p.UserID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Assignment])
}
