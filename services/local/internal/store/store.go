package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"math"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
	"veyleaf.local/service/internal/model"
)

type Store struct {
	db      *sql.DB
	mediaDB *sql.DB
}

func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, "veyleaf.sqlite3")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	f.Close()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	for _, pragma := range []string{"PRAGMA foreign_keys=ON", "PRAGMA journal_mode=WAL", "PRAGMA busy_timeout=5000"} {
		if _, err = db.Exec(pragma); err != nil {
			db.Close()
			return nil, err
		}
	}
	s := &Store{db: db}
	if err = s.migrate(); err != nil {
		db.Close()
		return nil, err
	}
	if err = s.syncSources(); err != nil {
		db.Close()
		return nil, err
	}
	if err = s.openMediaCache(dir); err != nil {
		// Media is disposable. An unavailable cache must not prevent access to
		// the independent personal database; image requests fail explicitly.
		log.Printf("图片缓存不可用，正文和个人资料仍可使用：%v", err)
	}
	return s, nil
}
func (s *Store) Close() error {
	var mediaErr error
	if s.mediaDB != nil {
		mediaErr = s.mediaDB.Close()
	}
	return errors.Join(mediaErr, s.db.Close())
}

func (s *Store) migrate() error {
	var version int
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version > 2 {
		return errors.New("数据库来自较新版本，请勿使用旧应用打开")
	}
	if version == 2 {
		return nil
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if version == 0 {
		_, err = tx.Exec(`
CREATE TABLE sources (id TEXT PRIMARY KEY, last_attempt TEXT NOT NULL DEFAULT '', last_success TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', etag TEXT NOT NULL DEFAULT '', last_modified TEXT NOT NULL DEFAULT '');
CREATE TABLE articles (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, metadata TEXT NOT NULL, html TEXT NOT NULL, plain_text TEXT NOT NULL, sort_time TEXT NOT NULL);
CREATE TABLE reading (article_id TEXT PRIMARY KEY REFERENCES articles(id), saved INTEGER NOT NULL DEFAULT 0, read INTEGER NOT NULL DEFAULT 0, progress REAL NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', opened_at TEXT NOT NULL DEFAULT '', position_revision TEXT NOT NULL DEFAULT '');
CREATE INDEX articles_sort ON articles(sort_time DESC, id);
CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);
PRAGMA user_version=1;`)
		if err != nil {
			return err
		}
	}
	// Additive migration: existing notes, bookmarks and legacy positions survive.
	_, err = tx.Exec("ALTER TABLE reading ADD COLUMN anchor TEXT NOT NULL DEFAULT ''; PRAGMA user_version=2;")
	if err != nil {
		return err
	}
	return tx.Commit()
}

// Catalog evolution is independent of schema evolution. Never replace an
// existing row: conditional request validators and success/error history belong
// to that source. Retired rows/articles are retained, not silently deleted.
func (s *Store) syncSources() error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, source := range model.Sources {
		if _, err = tx.Exec("INSERT INTO sources(id) VALUES(?) ON CONFLICT(id) DO NOTHING", source.ID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) Sources() ([]model.Source, error) {
	result := append([]model.Source{}, model.Sources...)
	for i := range result {
		r := &result[i]
		err := s.db.QueryRow(`SELECT last_attempt,last_success,error,etag,last_modified,(SELECT count(*) FROM articles WHERE source_id=?) FROM sources WHERE id=?`, r.ID, r.ID).Scan(&r.LastAttempt, &r.LastSuccess, &r.Error, &r.ETag, &r.LastModified, &r.ArticleCount)
		if err != nil {
			return nil, err
		}
	}
	return result, nil
}

// Source metadata and its new article snapshot commit together. A failed fetch
// only changes the attempt/error fields; it never removes cached articles.
func (s *Store) CommitFetch(sourceID string, articles []model.Article, etag, modified string, fetchErr error) error {
	now := time.Now().UTC().Format(time.RFC3339)
	if fetchErr != nil {
		_, err := s.db.Exec("UPDATE sources SET last_attempt=?,error=? WHERE id=?", now, fetchErr.Error(), sourceID)
		return err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, a := range articles {
		var previous string
		err := tx.QueryRow("SELECT metadata FROM articles WHERE id=?", a.ID).Scan(&previous)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if previous != "" {
			var old model.Article
			if err := json.Unmarshal([]byte(previous), &old); err != nil {
				return err
			}
			a.DiscoveredAt = old.DiscoveredAt
		}
		body, plain := a.HTML, a.Text
		a.HTML, a.Text = "", ""
		metadata, err := json.Marshal(a)
		if err != nil {
			return err
		}
		sortTime := a.PublishedAt
		if sortTime == "" {
			sortTime = a.DiscoveredAt
		}
		_, err = tx.Exec(`INSERT INTO articles(id,source_id,metadata,html,plain_text,sort_time) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET metadata=excluded.metadata,html=excluded.html,plain_text=excluded.plain_text,sort_time=excluded.sort_time`, a.ID, sourceID, string(metadata), body, plain, sortTime)
		if err != nil {
			return err
		}
		if _, err = tx.Exec("INSERT OR IGNORE INTO reading(article_id) VALUES(?)", a.ID); err != nil {
			return err
		}
	}
	_, err = tx.Exec("UPDATE sources SET last_attempt=?,last_success=?,error='',etag=?,last_modified=? WHERE id=?", now, now, etag, modified, sourceID)
	if err != nil {
		return err
	}
	return tx.Commit()
}

const articleSelect = `SELECT a.metadata,r.saved,r.read,r.progress,r.note,r.opened_at,r.position_revision,r.anchor FROM articles a JOIN reading r ON r.article_id=a.id `

type scanner interface{ Scan(...any) error }

func scanArticle(row scanner) (model.Article, error) {
	var a model.Article
	var metadata string
	var state model.ReadingState
	var anchor string
	err := row.Scan(&metadata, &state.Saved, &state.Read, &state.Progress, &state.Note, &state.OpenedAt, &state.PositionRevision, &anchor)
	if err != nil {
		return a, err
	}
	if err = json.Unmarshal([]byte(metadata), &a); err != nil {
		return a, err
	}
	if anchor != "" {
		if err = json.Unmarshal([]byte(anchor), &state.Anchor); err != nil {
			return a, err
		}
	}
	a.State = state
	return a, nil
}

func (s *Store) Articles(query string) ([]model.Article, error) {
	query = strings.TrimSpace(query)
	if len([]rune(query)) > 100 {
		return nil, errors.New("搜索词最多 100 字")
	}
	statement, args := articleSelect, []any{}
	if query != "" {
		// Literal substring matching intentionally supports 1–2 character Chinese
		// queries. There is no wildcard syntax or misleading FTS token boundary.
		statement += "WHERE instr(lower(a.plain_text || ' ' || json_extract(a.metadata,'$.title') || ' ' || r.note),lower(?))>0 "
		args = append(args, query)
	}
	rows, err := s.db.Query(statement+"ORDER BY a.sort_time DESC,a.id LIMIT 500", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []model.Article{}
	for rows.Next() {
		a, err := scanArticle(rows)
		if err != nil {
			return nil, err
		}
		// Lists omit full notes; selecting an article loads them. Search still
		// examines the stored note text, without returning every personal draft.
		a.State.Note = ""
		result = append(result, a)
	}
	return result, rows.Err()
}
func (s *Store) Article(id string) (model.Article, error) {
	a, err := scanArticle(s.db.QueryRow(articleSelect+"WHERE a.id=?", id))
	if err != nil {
		return a, err
	}
	err = s.db.QueryRow("SELECT html FROM articles WHERE id=?", id).Scan(&a.HTML)
	return a, err
}
func (s *Store) Snapshot() (model.Snapshot, error) {
	var result model.Snapshot
	var err error
	result.Articles, err = s.Articles("")
	if err != nil {
		return result, err
	}
	result.Sources, err = s.Sources()
	if err != nil {
		return result, err
	}
	err = s.db.QueryRow("SELECT value FROM preferences WHERE key='last_article'").Scan(&result.LastArticleID)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return result, err
}

func ValidatePatch(p model.ReadingPatch) error {
	if p.Anchor != nil {
		a := p.Anchor
		if a.BlockID == "" || len(a.BlockID) > 100 || a.TextOffset < 0 || a.TextOffset > 5_000_000 || math.IsNaN(a.Offset) || math.IsInf(a.Offset, 0) || math.Abs(a.Offset) > 20000 || len([]rune(a.Quote)) > 200 || p.PositionRevision == nil || len(*p.PositionRevision) != 64 {
			return errors.New("正文锚点无效")
		}
	}
	if p.Progress != nil && (math.IsNaN(*p.Progress) || math.IsInf(*p.Progress, 0) || *p.Progress < 0 || *p.Progress > 1) {
		return errors.New("阅读位置无效")
	}
	if p.Note != nil && len([]rune(*p.Note)) > 20000 {
		return errors.New("笔记最多 20,000 字")
	}
	if p.Progress != nil && (p.PositionRevision == nil || len(*p.PositionRevision) != 64) {
		return errors.New("阅读位置必须关联正文版本")
	}
	return nil
}
func (s *Store) UpdateReading(id string, p model.ReadingPatch) (model.ReadingState, error) {
	if err := ValidatePatch(p); err != nil {
		return model.ReadingState{}, err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return model.ReadingState{}, err
	}
	defer tx.Rollback()
	a, err := scanArticle(tx.QueryRow(articleSelect+"WHERE a.id=?", id))
	if err != nil {
		return model.ReadingState{}, err
	}
	r := a.State
	if p.Saved != nil {
		r.Saved = *p.Saved
	}
	if p.Read != nil {
		r.Read = *p.Read
	}
	if p.Note != nil {
		r.Note = *p.Note
	}
	if p.Progress != nil {
		// The reader may still display an older revision after a background fetch.
		// Keep that versioned position without rejecting independent note writes.
		// The reader only restores it when its displayed revision matches.
		r.Progress, r.PositionRevision = *p.Progress, *p.PositionRevision
	}
	if p.Anchor != nil {
		r.Anchor, r.PositionRevision = p.Anchor, *p.PositionRevision
	}
	if p.Opened != nil && *p.Opened {
		r.OpenedAt = time.Now().UTC().Format(time.RFC3339Nano)
		if _, err = tx.Exec("INSERT INTO preferences(key,value) VALUES('last_article',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", id); err != nil {
			return r, err
		}
	}
	anchor, err := json.Marshal(r.Anchor)
	if err != nil {
		return r, err
	}
	_, err = tx.Exec("UPDATE reading SET saved=?,read=?,progress=?,note=?,opened_at=?,position_revision=?,anchor=? WHERE article_id=?", r.Saved, r.Read, r.Progress, r.Note, r.OpenedAt, r.PositionRevision, string(anchor), id)
	if err != nil {
		return r, err
	}
	return r, tx.Commit()
}
