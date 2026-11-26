package store

import (
	"testing"
	"veyleaf.local/service/internal/model"
)

func TestV1MigrationPreservesPersonalState(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	a := fixture()
	if err = s.CommitFetch(a.SourceID, []model.Article{a}, "", "", nil); err != nil {
		t.Fatal(err)
	}
	if _, err = s.UpdateReading(a.ID, model.ReadingPatch{Saved: pointer(true), Note: pointer("不可丢失的笔记")}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("ALTER TABLE reading DROP COLUMN anchor; PRAGMA user_version=1;"); err != nil {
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
	if !got.State.Saved || got.State.Note != "不可丢失的笔记" || got.State.Anchor != nil {
		t.Fatalf("migration damaged state: %+v", got.State)
	}
	anchor := &model.ReadingAnchor{BlockID: "b-example-0", TextOffset: 12, Offset: 4, Quote: "位置引用"}
	if _, err = s.UpdateReading(a.ID, model.ReadingPatch{Anchor: anchor, PositionRevision: &a.Revision}); err != nil {
		t.Fatal(err)
	}
	got, err = s.Article(a.ID)
	if err != nil || got.State.Anchor.TextOffset != 12 || got.State.Note != "不可丢失的笔记" {
		t.Fatal("anchor write damaged personal state", err)
	}
}

func TestCatalogUpgradePreservesExistingState(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	a := fixture()
	if err = s.CommitFetch("ruanyf", []model.Article{a}, "keep-etag", "keep-modified", nil); err != nil {
		t.Fatal(err)
	}
	if _, err = s.UpdateReading(a.ID, model.ReadingPatch{Saved: pointer(true), Note: pointer("已有真实资料")}); err != nil {
		t.Fatal(err)
	}
	// Simulate the preceding version's two-source catalog with schema v2.
	if _, err = s.db.Exec("DELETE FROM sources WHERE id NOT IN ('ruanyf','tw93')"); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	for range 2 { // Reconciliation must also be idempotent.
		s, err = Open(dir)
		if err != nil {
			t.Fatal(err)
		}
		sources, err := s.Sources()
		if err != nil || len(sources) != len(model.Sources) {
			t.Fatalf("catalog not reconciled: %v", err)
		}
		if sources[0].ETag != "keep-etag" || sources[0].LastModified != "keep-modified" || sources[0].LastSuccess == "" {
			t.Fatal("existing source history lost")
		}
		for _, source := range sources[2:] {
			if source.LastAttempt != "" || source.ArticleCount != 0 {
				t.Fatal("new source fabricated history")
			}
		}
		got, err := s.Article(a.ID)
		if err != nil || !got.State.Saved || got.State.Note != "已有真实资料" {
			t.Fatal("personal state changed", err)
		}
		if err = s.Close(); err != nil {
			t.Fatal(err)
		}
	}
}
