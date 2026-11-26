package store

import (
	"errors"
	"strings"
	"testing"

	"veyleaf.local/service/internal/model"
)

func pointer[T any](value T) *T { return &value }
func fixture() model.Article {
	return model.Article{ID: "test", SourceID: "ruanyf", Title: "中文 API 设计", URL: "https://example.com/test", HTML: "<p>测试正文</p>", Text: "测试正文", PublishedAt: "2026-09-01T00:00:00Z", DiscoveredAt: "2026-09-02T00:00:00Z", Revision: strings.Repeat("a", 64), ContentKind: "feed"}
}

func TestPersistenceRefreshAndSearch(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	a := fixture()
	if err = s.CommitFetch("ruanyf", []model.Article{a}, "etag", "", nil); err != nil {
		t.Fatal(err)
	}
	p := model.ReadingPatch{Saved: pointer(true), Note: pointer("一个思考"), Progress: pointer(0.6), PositionRevision: pointer(a.Revision), Opened: pointer(true)}
	if _, err = s.UpdateReading(a.ID, p); err != nil {
		t.Fatal(err)
	}
	if _, err = s.UpdateReading(a.ID, model.ReadingPatch{Read: pointer(true)}); err != nil {
		t.Fatal(err)
	}
	a.HTML, a.Text, a.Revision = "<p>更新的正文</p>", "更新的正文", strings.Repeat("b", 64)
	if err = s.CommitFetch("ruanyf", []model.Article{a}, "etag2", "", nil); err != nil {
		t.Fatal(err)
	}
	if err = s.CommitFetch("ruanyf", nil, "", "", errors.New("offline")); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	got, err := s.Article(a.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !got.State.Saved || !got.State.Read || got.State.Note != "一个思考" || got.State.Progress != .6 || got.State.PositionRevision != strings.Repeat("a", 64) {
		t.Fatalf("state lost: %+v", got.State)
	}
	if got.HTML != a.HTML {
		t.Fatal("revision did not update")
	}
	for _, query := range []string{"中", "中文", "api", "思考", "正文"} {
		results, err := s.Articles(query)
		if err != nil || len(results) != 1 {
			t.Fatalf("search %q: %v, %d", query, err, len(results))
		}
	}
	results, err := s.Articles("%_'")
	if err != nil || len(results) != 0 {
		t.Fatal("wildcards should be literal")
	}
	snapshot, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.LastArticleID != a.ID || snapshot.Sources[0].Error != "offline" || snapshot.Sources[0].ETag != "etag2" {
		t.Fatalf("bad snapshot %+v", snapshot)
	}
	if _, err = s.UpdateReading(a.ID, p); err != nil {
		t.Fatal("older open reader must still be able to save notes", err)
	}
	got, err = s.Article(a.ID)
	if err != nil || got.State.PositionRevision == got.Revision {
		t.Fatal("old position was relabeled as new revision")
	}
}
func TestFailedSaveIsNotAcknowledged(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	a := fixture()
	if err = s.CommitFetch("ruanyf", []model.Article{a}, "", "", nil); err != nil {
		t.Fatal(err)
	}
	_, err = s.db.Exec(`CREATE TRIGGER block_notes BEFORE UPDATE ON reading BEGIN SELECT RAISE(ABORT, 'simulated disk failure'); END;`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.UpdateReading(a.ID, model.ReadingPatch{Note: pointer("must not claim saved")}); err == nil {
		t.Fatal("failed transaction acknowledged")
	}
	got, err := s.Article(a.ID)
	if err != nil || got.State.Note != "" {
		t.Fatal("failed transaction changed data")
	}
}
func TestInvalidState(t *testing.T) {
	for _, p := range []model.ReadingPatch{{Progress: pointer(1.1)}, {Progress: pointer(.5)}, {Note: pointer(strings.Repeat("中", 20001))}} {
		if ValidatePatch(p) == nil {
			t.Error("invalid patch accepted")
		}
	}
}
