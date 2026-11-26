package store

import (
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"time"

	"veyleaf.local/service/internal/model"
)

const MediaBudget = 256 << 20

var ErrMediaUnavailable = errors.New("图片缓存不可用；正文和个人资料仍可使用")

func (s *Store) openMediaCache(dir string) error {
	path := filepath.Join(dir, "media-cache.sqlite3")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	f.Close()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY,mime TEXT NOT NULL,data BLOB NOT NULL,width INTEGER NOT NULL,height INTEGER NOT NULL,accessed INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS images_lru ON images(accessed);`)
	if err != nil {
		db.Close()
		return err
	}
	s.mediaDB = db
	return nil
}

func (s *Store) ImageInfo(ref *model.ImageReference) error {
	if s.mediaDB == nil {
		return ErrMediaUnavailable
	}
	err := s.mediaDB.QueryRow("SELECT width,height FROM images WHERE id=?", ref.ID).Scan(&ref.Width, &ref.Height)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err == nil {
		ref.Cached = true
	}
	return err
}

func (s *Store) Image(id string) (model.CachedImage, error) {
	var result model.CachedImage
	result.ID = id
	if s.mediaDB == nil {
		return result, ErrMediaUnavailable
	}
	err := s.mediaDB.QueryRow("SELECT mime,data,width,height FROM images WHERE id=?", id).Scan(&result.MIME, &result.Data, &result.Width, &result.Height)
	if err != nil {
		return result, err
	}
	_, err = s.mediaDB.Exec("UPDATE images SET accessed=? WHERE id=?", time.Now().UnixNano(), id)
	return result, err
}

// Media is a disposable, separately locked cache. LRU eviction never touches the
// personal database. The budget measures encoded payload, not SQLite file size.
func (s *Store) SaveImage(image model.CachedImage) error {
	if s.mediaDB == nil {
		return ErrMediaUnavailable
	}
	if len(image.Data) > 8<<20 {
		return errors.New("处理后的图片超过缓存上限")
	}
	tx, err := s.mediaDB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.Exec("INSERT INTO images(id,mime,data,width,height,accessed) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET mime=excluded.mime,data=excluded.data,width=excluded.width,height=excluded.height,accessed=excluded.accessed", image.ID, image.MIME, image.Data, image.Width, image.Height, time.Now().UnixNano())
	if err != nil {
		return err
	}
	if err = trimImages(tx, MediaBudget, 1024); err != nil {
		return err
	}
	return tx.Commit()
}

// Keep policy separate from insertion so both limits can be tested without
// allocating the production-sized cache. Eviction is part of the same commit.
func trimImages(tx *sql.Tx, byteBudget, countBudget int64) error {
	for {
		var size, count int64
		if err := tx.QueryRow("SELECT coalesce(sum(length(data)),0),count(*) FROM images").Scan(&size, &count); err != nil {
			return err
		}
		if size <= byteBudget && count <= countBudget {
			return nil
		}
		if _, err := tx.Exec("DELETE FROM images WHERE id=(SELECT id FROM images ORDER BY accessed,id LIMIT 1)"); err != nil {
			return err
		}
	}
}
