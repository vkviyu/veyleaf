package api

import (
	"encoding/json"
	"io"
	"net/http"

	"veyleaf.local/service/internal/model"
)

func (a *Server) layout(w http.ResponseWriter, r *http.Request) {
	preference, err := a.store.Layout()
	if err != nil {
		dataError(w, err)
		return
	}
	reply(w, preference)
}

func (a *Server) setLayout(w http.ResponseWriter, r *http.Request) {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	d.DisallowUnknownFields()
	var preference model.LayoutPreference
	if err := d.Decode(&preference); err != nil || !preference.Layout.Valid() {
		fail(w, 400, "阅读布局无效")
		return
	}
	if err := d.Decode(new(any)); err != io.EOF {
		fail(w, 400, "阅读布局参数必须是单个对象")
		return
	}
	if err := a.store.SetLayout(preference.Layout); err != nil {
		dataError(w, err)
		return
	}
	reply(w, preference)
}
