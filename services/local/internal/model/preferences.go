package model

// LayoutMode changes presentation only, never the current reading collection.
type LayoutMode string

const (
	LayoutTop     LayoutMode = "top"
	LayoutColumns LayoutMode = "columns"
)

func (m LayoutMode) Valid() bool {
	return m == LayoutTop || m == LayoutColumns
}

type LayoutPreference struct {
	Layout LayoutMode `json:"layout"`
}
