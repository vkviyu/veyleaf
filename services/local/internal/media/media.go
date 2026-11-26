// Package media fetches only images already referenced by a cached article.
// All accepted images are decoded and re-encoded: no SVG, HTML or remote scripts
// enter the renderer. GIF uses its first frame; unsupported animation variants
// fail explicitly rather than passing original bytes through to the renderer.
package media

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
	"golang.org/x/net/html"
	"veyleaf.local/service/internal/model"
	"veyleaf.local/service/internal/publichttp"
	"veyleaf.local/service/internal/store"
)

const MaxBytes = 8 << 20
const MaxPixels = 40_000_000
const MaxEdge = 1800

var ErrNotCached = errors.New("图片尚未缓存，可联网加载")
var ErrUnlisted = errors.New("图片不属于这篇文章")

type Service struct {
	store   *store.Store
	client  *http.Client
	network chan struct{}
	decoder chan struct{}
}

func New(s *store.Store) *Service {
	return &Service{s, publichttp.NewClient(22*time.Second, false), make(chan struct{}, 2), make(chan struct{}, 1)}
}

func References(body, baseURL string) []model.ImageReference {
	result := []model.ImageReference{}
	base, err := url.Parse(baseURL)
	if err != nil {
		return result
	}
	doc, err := html.Parse(strings.NewReader(body))
	if err != nil {
		return result
	}
	seen := map[string]bool{}
	for node := range doc.Descendants() {
		if node.Type != html.ElementNode || node.Data != "img" {
			continue
		}
		attrs := map[string]string{}
		for _, a := range node.Attr {
			attrs[a.Key] = a.Val
		}
		raw := strings.TrimSpace(attrs["src"])
		if raw == "" {
			continue
		}
		u, err := url.Parse(raw)
		if err != nil {
			continue
		}
		u = base.ResolveReference(u)
		u.Fragment = ""
		if !publichttp.AllowedURL(u) {
			continue
		}
		sum := sha256.Sum256([]byte(u.String()))
		id := hex.EncodeToString(sum[:])
		if seen[id] {
			continue
		}
		seen[id] = true
		w, _ := strconv.Atoi(attrs["width"])
		h, _ := strconv.Atoi(attrs["height"])
		if w < 1 || h < 1 || w > 16384 || h > 16384 {
			w, h = 0, 0
		}
		alt := []rune(attrs["alt"])
		if len(alt) > 200 {
			alt = alt[:200]
		}
		result = append(result, model.ImageReference{ID: id, URL: u.String(), Alt: string(alt), Width: w, Height: h})
		if len(result) == 100 {
			break
		}
	}
	return result
}

func (s *Service) References(a model.Article) []model.ImageReference {
	refs := References(a.HTML, a.URL)
	for i := range refs {
		// Geometry is an optional hint. Cache failures are reported by Get;
		// they must never make a cached article's text or notes inaccessible.
		_ = s.store.ImageInfo(&refs[i])
	}
	return refs
}

func (s *Service) Get(ctx context.Context, a model.Article, id string, cacheOnly bool) (model.CachedImage, error) {
	var ref *model.ImageReference
	for _, candidate := range References(a.HTML, a.URL) {
		if candidate.ID == id {
			ref = &candidate
			break
		}
	}
	if ref == nil {
		return model.CachedImage{}, ErrUnlisted
	}
	if cached, err := s.store.Image(id); err == nil {
		return cached, nil
	} else if !errors.Is(err, sql.ErrNoRows) {
		return cached, err
	}
	if cacheOnly {
		return model.CachedImage{}, ErrNotCached
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	select {
	case s.network <- struct{}{}:
		defer func() { <-s.network }()
	case <-ctx.Done():
		return model.CachedImage{}, errors.New("图片等待超时，请重试")
	}
	// Another view may have filled the cache while this request waited.
	if cached, err := s.store.Image(id); err == nil {
		return cached, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, ref.URL, nil)
	if err != nil {
		return model.CachedImage{}, err
	}
	req.Header.Set("User-Agent", "Veyleaf-Local-Reader/0.0 (personal image cache)")
	req.Header.Set("Accept", "image/jpeg,image/png,image/webp,image/gif")
	res, err := s.client.Do(req)
	if err != nil {
		return model.CachedImage{}, errors.New("图片连接失败或超时，可稍后重试")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return model.CachedImage{}, fmt.Errorf("图片来源返回 HTTP %d", res.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, MaxBytes+1))
	if err != nil {
		return model.CachedImage{}, errors.New("图片未完整接收")
	}
	select {
	case s.decoder <- struct{}{}:
		defer func() { <-s.decoder }()
	case <-ctx.Done():
		return model.CachedImage{}, errors.New("图片处理等待超时")
	}
	result, err := Normalize(id, data)
	if err != nil {
		return result, err
	}
	if err = ctx.Err(); err != nil {
		return result, errors.New("图片处理超时")
	}
	if err = s.store.SaveImage(result); err != nil {
		return result, errors.New("图片无法写入本地缓存")
	}
	return result, nil
}

func Normalize(id string, data []byte) (model.CachedImage, error) {
	var result model.CachedImage
	result.ID = id
	if len(data) > MaxBytes {
		return result, errors.New("图片超过 8 MiB 上限")
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return result, errors.New("不支持或已损坏的图片格式")
	}
	if format != "jpeg" && format != "png" && format != "gif" && format != "webp" {
		return result, errors.New("只支持 JPEG、PNG、WebP 和 GIF 静态预览")
	}
	if config.Width < 1 || config.Height < 1 || config.Width > 16384 || config.Height > 16384 || int64(config.Width)*int64(config.Height) > MaxPixels {
		return result, errors.New("图片像素尺寸超过安全上限")
	}
	decoded, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return result, errors.New("图片解码失败")
	}
	w, h := config.Width, config.Height
	if w > MaxEdge || h > MaxEdge {
		if w >= h {
			h = max(1, h*MaxEdge/w)
			w = MaxEdge
		} else {
			w = max(1, w*MaxEdge/h)
			h = MaxEdge
		}
	}
	if w != config.Width || h != config.Height {
		scaled := image.NewRGBA(image.Rect(0, 0, w, h))
		draw.ApproxBiLinear.Scale(scaled, scaled.Bounds(), decoded, decoded.Bounds(), draw.Src, nil)
		decoded = scaled
	}
	var buffer bytes.Buffer
	if format == "jpeg" {
		result.MIME = "image/jpeg"
		err = jpeg.Encode(&buffer, decoded, &jpeg.Options{Quality: 86})
	} else {
		result.MIME = "image/png"
		err = png.Encode(&buffer, decoded)
	}
	if err != nil {
		return result, errors.New("图片预览生成失败")
	}
	if buffer.Len() > MaxBytes {
		return result, errors.New("图片预览超过缓存上限")
	}
	result.Data, result.Width, result.Height = buffer.Bytes(), w, h
	return result, nil
}
