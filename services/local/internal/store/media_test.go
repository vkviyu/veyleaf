package store

import (
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"veyleaf.local/service/internal/model"
)

func TestUnavailableMediaDoesNotBlockPersonalData(t *testing.T) {
	dir := t.TempDir()
	// A directory where SQLite expects a file simulates an inaccessible cache.
	if err := os.Mkdir(filepath.Join(dir, "media-cache.sqlite3"), 0700); err != nil {
		t.Fatal(err)
	}
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	a := fixture()
	if err = s.CommitFetch("ruanyf", []model.Article{a}, "", "", nil); err != nil {
		t.Fatal(err)
	}
	if _, err = s.UpdateReading(a.ID, model.ReadingPatch{Note: pointer("图片坏了仍能保存")}); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Article(a.ID); err != nil || got.State.Note != "图片坏了仍能保存" {
		t.Fatalf("personal database unavailable: %v", err)
	}
	if _, err = s.Image("test"); !errors.Is(err, ErrMediaUnavailable) {
		t.Fatal(err)
	}
	if err = s.ImageInfo(&model.ImageReference{ID: "test"}); !errors.Is(err, ErrMediaUnavailable) {
		t.Fatal(err)
	}
	if err = s.SaveImage(model.CachedImage{ID: "test"}); !errors.Is(err, ErrMediaUnavailable) {
		t.Fatal(err)
	}
}

func TestMediaEvictionPreservesPersonalData(t *testing.T) {
	for _, policy := range []struct {
		name         string
		bytes, count int64
	}{{"payload", 8, 100}, {"entries", 100, 2}} {
		t.Run(policy.name, func(t *testing.T) {
			s, err := Open(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			a := fixture()
			if err = s.CommitFetch("ruanyf", []model.Article{a}, "", "", nil); err != nil {
				t.Fatal(err)
			}
			if _, err = s.UpdateReading(a.ID, model.ReadingPatch{Note: pointer("保留笔记"), Saved: pointer(true)}); err != nil {
				t.Fatal(err)
			}
			for i, id := range []string{"old", "middle", "new"} {
				if err = s.SaveImage(model.CachedImage{ID: id, MIME: "image/png", Data: []byte("test"), Width: 1, Height: 1}); err != nil {
					t.Fatal(err)
				}
				// Deterministic age, with no dependence on clock resolution.
				if _, err = s.mediaDB.Exec("UPDATE images SET accessed=? WHERE id=?", i, id); err != nil {
					t.Fatal(err)
				}
			}
			if _, err = s.Image("old"); err != nil {
				t.Fatal(err)
			} // becomes most recently used
			tx, err := s.mediaDB.Begin()
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback()
			if err = trimImages(tx, policy.bytes, policy.count); err != nil {
				t.Fatal(err)
			}
			if err = tx.Commit(); err != nil {
				t.Fatal(err)
			}
			if _, err = s.Image("middle"); !errors.Is(err, sql.ErrNoRows) {
				t.Fatalf("oldest entry retained: %v", err)
			}
			for _, id := range []string{"old", "new"} {
				if _, err = s.Image(id); err != nil {
					t.Fatal(err)
				}
			}
			got, err := s.Article(a.ID)
			if err != nil || !got.State.Saved || got.State.Note != "保留笔记" {
				t.Fatalf("personal state changed: %+v %v", got.State, err)
			}
		})
	}
}
