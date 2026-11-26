package api

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"veyleaf.local/service/internal/feed"
	"veyleaf.local/service/internal/model"
	"veyleaf.local/service/internal/store"
)

type fakeFetcher struct{}

func (fakeFetcher) Fetch(_ context.Context, s model.Source) (feed.Result, error) {
	if s.ID == "tw93" {
		return feed.Result{}, errors.New("source timeout")
	}
	return feed.Result{Articles: []model.Article{{ID: "article-" + s.ID, SourceID: s.ID, Title: "one", Revision: strings.Repeat("a", 64)}}}, nil
}
func TestAPITrustAndRefreshIsolation(t *testing.T) {
	db, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	handler := New(db, fakeFetcher{}, "test-token")
	call := func(method, path, token, origin, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Authorization", token)
		r.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	if call("GET", "/api/snapshot", "", "", "").Code != 401 {
		t.Fatal("unauthenticated request accepted")
	}
	if call("GET", "/api/snapshot", "Bearer test-token", "https://evil.test", "").Code != 401 {
		t.Fatal("browser origin accepted")
	}
	if call("POST", "/api/refresh", "Bearer test-token", "", "").Code != http.StatusOK {
		t.Fatal("refresh failed")
	}
	snapshot, err := db.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshot.Articles) != len(model.Sources)-1 || snapshot.Sources[1].Error != "source timeout" {
		t.Fatal("failed source blocked successful source")
	}
	if call("POST", "/api/refresh", "Bearer test-token", "", "").Code != 429 {
		t.Fatal("refresh rate limit missing")
	}
	if call("PATCH", "/api/articles/article/reading", "Bearer test-token", "", `{"evil":true}`).Code != 400 {
		t.Fatal("unknown patch accepted")
	}
	if call("GET", "/api/articles/missing", "Bearer test-token", "", "").Code != 404 {
		t.Fatal("missing article not distinguished")
	}
}
