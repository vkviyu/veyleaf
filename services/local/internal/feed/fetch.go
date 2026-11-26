package feed

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"

	"veyleaf.local/service/internal/model"
	"veyleaf.local/service/internal/publichttp"
)

type Fetcher struct{ client *http.Client }
type Result struct {
	Articles           []model.Article
	ETag, LastModified string
	Unchanged          bool
}

func NewFetcher() *Fetcher {
	return &Fetcher{client: publichttp.NewClient(35*time.Second, true)}
}

func (f *Fetcher) Fetch(ctx context.Context, source model.Source) (Result, error) {
	u, err := url.Parse(source.FeedURL)
	if err != nil || !publichttp.AllowedURL(u) {
		return Result{}, errors.New("来源必须使用 HTTPS")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, source.FeedURL, nil)
	if err != nil {
		return Result{}, err
	}
	req.Header.Set("User-Agent", "Veyleaf-Local-Reader/0.0 (personal RSS reader)")
	req.Header.Set("Accept", "application/atom+xml, application/rss+xml, application/xml, text/xml")
	if source.ETag != "" {
		req.Header.Set("If-None-Match", source.ETag)
	}
	if source.LastModified != "" {
		req.Header.Set("If-Modified-Since", source.LastModified)
	}
	res, err := f.client.Do(req)
	if err != nil {
		return Result{}, errors.New("来源连接失败或超时；已缓存内容仍可阅读")
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotModified {
		return Result{Unchanged: true, ETag: source.ETag, LastModified: source.LastModified}, nil
	}
	if res.StatusCode != http.StatusOK {
		return Result{}, fmt.Errorf("来源返回 HTTP %d", res.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, MaxBytes+1))
	if err != nil {
		return Result{}, errors.New("来源响应未完整接收")
	}
	articles, err := Parse(data, source, time.Now())
	if err != nil {
		return Result{}, err
	}
	return Result{Articles: articles, ETag: res.Header.Get("ETag"), LastModified: res.Header.Get("Last-Modified")}, nil
}
