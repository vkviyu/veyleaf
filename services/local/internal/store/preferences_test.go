package store

import (
	"reflect"
	"testing"

	"veyleaf.local/service/internal/model"
)

func TestLayoutPreferencePersistenceAndIsolation(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	got, err := s.Layout()
	if err != nil || got.Layout != model.LayoutTop {
		t.Fatalf("default: %+v, %v", got, err)
	}
	a := fixture()
	if err := s.CommitFetch(a.SourceID, []model.Article{a}, "", "", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := s.UpdateReading(a.ID, model.ReadingPatch{Opened: pointer(true), Note: pointer("keep"), Saved: pointer(true)}); err != nil {
		t.Fatal(err)
	}
	before, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if err := s.SetLayout(model.LayoutColumns); err != nil {
		t.Fatal(err)
	}
	if err := s.SetLayout("invalid"); err == nil {
		t.Fatal("invalid mode accepted")
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	got, err = s.Layout()
	if err != nil || got.Layout != model.LayoutColumns {
		t.Fatalf("reopen: %+v, %v", got, err)
	}
	after, err := s.Snapshot()
	if err != nil || !reflect.DeepEqual(before, after) {
		t.Fatal("layout changed reading data", err)
	}
	if _, err := s.db.Exec(`UPDATE preferences SET value = 'unrecognized' WHERE key = 'reading_layout'`); err != nil {
		t.Fatal(err)
	}
	got, err = s.Layout()
	if err != nil || got.Layout != model.LayoutTop {
		t.Fatal("unrecognized mode must fall back to top", err)
	}
	if _, err := s.db.Exec(`CREATE TRIGGER block_layout BEFORE UPDATE ON preferences BEGIN SELECT RAISE(ABORT, 'disk failure'); END;`); err != nil {
		t.Fatal(err)
	}
	if err := s.SetLayout(model.LayoutColumns); err == nil {
		t.Fatal("failed save acknowledged")
	}
}
