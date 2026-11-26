package store

import (
	"database/sql"
	"errors"

	"veyleaf.local/service/internal/model"
)

func (s *Store) Layout() (model.LayoutPreference, error) {
	var mode model.LayoutMode
	err := s.db.QueryRow(`SELECT value FROM preferences WHERE key = 'reading_layout'`).Scan(&mode)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return model.LayoutPreference{}, err
	}
	// Missing or unrecognized values do not prevent opening the personal library.
	if !mode.Valid() {
		mode = model.LayoutTop
	}
	return model.LayoutPreference{Layout: mode}, nil
}

func (s *Store) SetLayout(mode model.LayoutMode) error {
	if !mode.Valid() {
		return errors.New("阅读布局无效")
	}
	_, err := s.db.Exec(`INSERT INTO preferences(key, value) VALUES ('reading_layout', ?)
		ON CONFLICT(key) DO UPDATE SET value = excluded.value`, mode)
	return err
}
