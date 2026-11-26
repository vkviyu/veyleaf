package api

import (
	"net/http/httptest"
	"strings"
	"testing"

	"veyleaf.local/service/internal/model"
	"veyleaf.local/service/internal/store"
)

func TestLayoutAPIValidationAndTrust(t *testing.T) {
	s, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	handler := New(s, fakeFetcher{}, "test-token")
	call := func(method, body, token, origin string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "/api/preferences/layout", strings.NewReader(body))
		r.Header.Set("Authorization", token)
		r.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	if w := call("GET", "", "Bearer test-token", ""); w.Code != 200 || !strings.Contains(w.Body.String(), `"layout":"top"`) {
		t.Fatal("default", w)
	}
	for _, method := range []string{"GET", "PUT"} {
		if w := call(method, `{"layout":"columns"}`, "", ""); w.Code != 401 {
			t.Fatal("token required", w)
		}
		if w := call(method, `{"layout":"columns"}`, "Bearer test-token", "https://example.com"); w.Code != 401 {
			t.Fatal("origin accepted", w)
		}
	}
	for _, body := range []string{`{}`, `null`, `[]`, `{"layout":1}`, `{"layout":"wrong"}`, `{"layout":"top","key":"last_article"}`, `{"layout":"top"} {}`, `{"layout":"top"}garbage`, strings.Repeat(" ", 1025) + `{"layout":"top"}`} {
		if w := call("PUT", body, "Bearer test-token", ""); w.Code != 400 {
			t.Fatalf("accepted %q: %v", body, w)
		}
	}
	if w := call("PUT", `{"layout":"columns"}`, "Bearer test-token", ""); w.Code != 200 {
		t.Fatal("save", w)
	}
	got, err := s.Layout()
	if err != nil || got.Layout != model.LayoutColumns {
		t.Fatal("save did not persist", got, err)
	}
}
