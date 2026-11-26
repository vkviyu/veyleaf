package api

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"time"

	"veyleaf.local/service/internal/feed"
	"veyleaf.local/service/internal/media"
	"veyleaf.local/service/internal/model"
	"veyleaf.local/service/internal/store"
)

type Fetcher interface {
	Fetch(context.Context, model.Source) (feed.Result, error)
}
type Server struct {
	store       *store.Store
	fetcher     Fetcher
	refreshMu   sync.Mutex
	lastRefresh time.Time
	media       *media.Service
}

func New(s *store.Store, f Fetcher, token string) http.Handler {
	a := &Server{store: s, fetcher: f, media: media.New(s)}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/snapshot", a.snapshot)
	mux.HandleFunc("GET /api/preferences/layout", a.layout)
	mux.HandleFunc("PUT /api/preferences/layout", a.setLayout)
	mux.HandleFunc("GET /api/articles", a.articles)
	mux.HandleFunc("GET /api/articles/{id}", a.article)
	mux.HandleFunc("GET /api/articles/{id}/images/{image}", a.image)
	mux.HandleFunc("PATCH /api/articles/{id}/reading", a.reading)
	mux.HandleFunc("POST /api/refresh", a.refresh)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		// No CORS: web pages must not gain access to this local personal database.
		if r.Header.Get("Origin") != "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) != 1 {
			fail(w, http.StatusUnauthorized, "无权访问本地服务")
			return
		}
		mux.ServeHTTP(w, r)
	})
}
func reply(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(value)
}
func fail(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": message})
}
func dataError(w http.ResponseWriter, err error) {
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 404, "文章不在本地缓存中")
	} else {
		fail(w, 500, "本地数据操作失败；未确认保存，请重试")
	}
}
func (a *Server) snapshot(w http.ResponseWriter, r *http.Request) {
	result, err := a.store.Snapshot()
	if err != nil {
		dataError(w, err)
		return
	}
	reply(w, result)
}
func (a *Server) articles(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	if len([]rune(q)) > 100 {
		fail(w, 400, "搜索词最多 100 字")
		return
	}
	result, err := a.store.Articles(q)
	if err != nil {
		dataError(w, err)
		return
	}
	reply(w, result)
}
func (a *Server) article(w http.ResponseWriter, r *http.Request) {
	result, err := a.store.Article(r.PathValue("id"))
	if err != nil {
		dataError(w, err)
		return
	}
	result.Images = a.media.References(result)
	reply(w, result)
}

func (a *Server) image(w http.ResponseWriter, r *http.Request) {
	article, err := a.store.Article(r.PathValue("id"))
	if err != nil {
		dataError(w, err)
		return
	}
	result, err := a.media.Get(r.Context(), article, r.PathValue("image"), r.URL.Query().Get("cache_only") == "true")
	if err != nil {
		status := http.StatusBadGateway
		if errors.Is(err, media.ErrUnlisted) {
			status = 403
		}
		if errors.Is(err, media.ErrNotCached) {
			status = 404
		}
		fail(w, status, err.Error())
		return
	}
	reply(w, result)
}
func (a *Server) reading(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 100_000)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	var patch model.ReadingPatch
	if err := d.Decode(&patch); err != nil {
		fail(w, 400, "保存参数无效")
		return
	}
	if err := store.ValidatePatch(patch); err != nil {
		fail(w, 400, err.Error())
		return
	}
	result, err := a.store.UpdateReading(r.PathValue("id"), patch)
	if err != nil {
		dataError(w, err)
		return
	}
	reply(w, result)
}
func (a *Server) refresh(w http.ResponseWriter, r *http.Request) {
	if !a.refreshMu.TryLock() {
		fail(w, 409, "来源正在更新")
		return
	}
	defer a.refreshMu.Unlock()
	if time.Since(a.lastRefresh) < time.Minute {
		fail(w, 429, "刚刚检查过来源，请一分钟后再试")
		return
	}
	a.lastRefresh = time.Now()
	sources, err := a.store.Sources()
	if err != nil {
		dataError(w, err)
		return
	}
	var wg sync.WaitGroup
	errCh := make(chan error, len(sources))
	for _, source := range sources {
		wg.Go(func() {
			result, fetchErr := a.fetcher.Fetch(r.Context(), source)
			errCh <- a.store.CommitFetch(source.ID, result.Articles, result.ETag, result.LastModified, fetchErr)
		})
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		if err != nil {
			dataError(w, err)
			return
		}
	}
	a.snapshot(w, r)
}
