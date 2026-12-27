package workspaces

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	"image/png"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"freightflow/internal/identity"
	"freightflow/internal/platform/problem"
)

type ShiftList struct {
	Revision int64    `json:"revision"`
	Dates    []string `json:"dates"`
}

// Смена и состав машин в автопарке имеют общую ревизию. Блокировка
// пространства в Apply исключает правку диспетчером до конца согласования.
func checkShift(ctx context.Context, tx pgx.Tx, p identity.Principal, space uuid.UUID, action string, card *Card) error {
	if !p.Has(identity.PermFleetManage) {
		return problem.Forbidden
	}
	day, err := time.Parse(time.DateOnly, card.Shift)
	if err != nil || day.Year() < 2000 || day.Year() > 2100 {
		return problem.BadRequest
	}
	var revision int64
	err = tx.QueryRow(ctx, `SELECT f.revision FROM team.fleet f JOIN team.dispatch d USING(space_id)
 WHERE f.space_id=$1 AND d.service_date=$2`, space, day).Scan(&revision)
	if err != nil {
		return err
	}
	if action != "reject" && revision != card.FleetRevision {
		return problem.Conflict.WithDetail("Автопарк изменился. Проверьте смену и передайте на согласование текущую версию.")
	}
	if card.Status == "review" {
		var ok bool
		err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM team.member m JOIN core.app_user u ON u.id=m.user_id
 JOIN core.user_role r ON r.user_id=m.user_id JOIN core.role_permission rp USING(role_code)
 WHERE m.space_id=$1 AND u.status='active' AND rp.permission='fleet.manage'
 AND (m.user_id=$2 OR $2::uuid IS NULL AND m.role='owner'))`, space, card.Reviewer).Scan(&ok)
		if err != nil {
			return err
		}
		if !ok {
			return problem.BadRequest.WithDetail("Для согласования смены выберите участника с доступом к автопарку.")
		}
	}
	return nil
}

type Incoming struct {
	Space   uuid.UUID `json:"space"`
	Project uuid.UUID `json:"project"`
	Name    string    `json:"name"`
	ID      uuid.UUID `json:"id"`
	Author  string    `json:"author"`
	Body    string    `json:"body"`
	Time    time.Time `json:"time"`
}

func (s *Service) Inbox(ctx context.Context, p identity.Principal) ([]Incoming, error) {
	if !p.Has(identity.PermMapView) || p.TokenID != nil || p.ReadOnly {
		return nil, problem.Forbidden
	}
	rows, err := s.pool.Query(ctx, `SELECT i.space_id,i.project_id,a.name,i.card_id,
 coalesce(u.name,'Бывший участник'),left(r.payload->>'body',180),r.created_at
 FROM team.project_inbox i JOIN team.project_access a ON a.id=i.project_id AND a.user_id=i.user_id
 JOIN team.revision r USING(project_id,card_id,version) LEFT JOIN core.app_user u ON u.id=r.author_id
 WHERE i.user_id=$1 ORDER BY i.card_id DESC LIMIT 50`, p.UserID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Incoming])
}

type FileInfo struct {
	By   uuid.UUID `json:"by"`
	Name string    `json:"name"`
	Size int       `json:"size"`
}
type Upload struct {
	Name string `json:"name"`
	Data []byte `json:"data"`
}

const maxFile = 1 << 20

var imageSlots = make(chan struct{}, 2)

func (f *Upload) normalize() error {
	bad := problem.BadRequest.WithDetail("Выберите непустой TXT в UTF-8, PNG или JPEG размером до 1 МБ. Для изображений предел — 6 мегапикселей.")
	stem, ext, ok := strings.Cut(strings.TrimSpace(f.Name), ".")
	stem = strings.TrimSpace(stem)
	if !ok || len(f.Data) == 0 || len(f.Data) > maxFile || len(stem) == 0 || utf8.RuneCountInString(stem) > 90 {
		return bad
	}
	for _, r := range stem {
		if !unicode.IsLetter(r) && !unicode.IsDigit(r) && !strings.ContainsRune(" _()-", r) {
			return problem.BadRequest.WithDetail("В имени файла разрешены буквы, цифры, пробелы, дефисы, скобки и подчёркивания.")
		}
	}
	ext = strings.ToLower(ext)
	if ext == "txt" {
		if !utf8.Valid(f.Data) || bytes.IndexByte(f.Data, 0) >= 0 {
			return bad
		}
		f.Name = stem + ".txt"
		return nil
	}
	if ext == "jpg" {
		ext = "jpeg"
	}
	if ext != "jpeg" && ext != "png" {
		return bad
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(f.Data))
	if err != nil || format != ext || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > 6000 || cfg.Height > 6000 || cfg.Width*cfg.Height > 6000000 {
		return bad
	}
	select {
	case imageSlots <- struct{}{}:
		defer func() { <-imageSlots }()
	default:
		return problem.TooMany.WithDetail("Сейчас обрабатываются другие изображения. Повторите отправку чуть позже.")
	}
	// Пересобираем только пиксели. В файл не попадут EXIF, координаты снимка
	// и данные, приписанные в конец изображения.
	img, _, err := image.Decode(bytes.NewReader(f.Data))
	if err != nil {
		return bad
	}
	var out bytes.Buffer
	if format == "jpeg" {
		err = jpeg.Encode(&out, img, &jpeg.Options{Quality: 88})
	} else {
		err = png.Encode(&out, img)
	}
	if err != nil || out.Len() > maxFile {
		return bad
	}
	f.Name = stem + "." + format
	f.Data = out.Bytes()
	return nil
}

func (f *Upload) save(ctx context.Context, tx pgx.Tx, project, card uuid.UUID) error {
	var used int64
	if err := tx.QueryRow(ctx, `SELECT coalesce(sum(octet_length(body)),0) FROM team.message_file WHERE project_id=$1`, project).Scan(&used); err != nil {
		return err
	}
	if used+int64(len(f.Data)) > 32*maxFile {
		return problem.Conflict.WithDetail("Для вложений проекта выделено 32 МБ. Удалите ненужные файлы.")
	}
	return changed(tx.Exec(ctx, `INSERT INTO team.message_file(project_id,card_id,filename,body) VALUES($1,$2,$3,$4)`, project, card, f.Name, f.Data))
}

func (s *Service) Attachment(ctx context.Context, p identity.Principal, space, project, card uuid.UUID) (*Upload, error) {
	if !p.Has(identity.PermMapView) || p.TokenID != nil || p.ReadOnly {
		return nil, problem.Forbidden
	}
	var f Upload
	err := s.pool.QueryRow(ctx, `SELECT f.filename,f.body FROM team.message_file f JOIN team.project_access a ON a.id=f.project_id
 WHERE a.space_id=$1 AND f.project_id=$2 AND f.card_id=$3 AND a.user_id=$4`, space, project, card, p.UserID).Scan(&f.Name, &f.Data)
	return &f, err
}

func (c *Command) removeAttachment(ctx context.Context, tx pgx.Tx, user uuid.UUID, role string) error {
	err := changed(tx.Exec(ctx, `DELETE FROM team.message_file f USING team.revision r
 WHERE f.project_id=$1 AND f.card_id=$2 AND r.project_id=f.project_id AND r.card_id=f.card_id
 AND r.version=1 AND (r.author_id=$3 OR $4)`, c.Target, c.Project.ID, user, role == owner))
	if err != nil {
		return err
	}
	return changed(tx.Exec(ctx, `INSERT INTO team.revision(project_id,card_id,version,author_id,action,reason,payload)
 SELECT project_id,card_id,2,$3,'edit','Вложение удалено',payload-'attachment'
 FROM team.revision WHERE project_id=$1 AND card_id=$2 AND version=1`, c.Target, c.Project.ID, user))
}
