package media

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"veyleaf.local/service/internal/model"
	"veyleaf.local/service/internal/store"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func picture() []byte {
	var buffer bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 2000, 1000))
	img.Set(2, 2, color.RGBA{R: 200, A: 255})
	_ = png.Encode(&buffer, img)
	return buffer.Bytes()
}

func TestUnavailableCacheLeavesReferencesAvailable(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "media-cache.sqlite3"), 0700); err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc := New(db)
	svc.client = &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
		t.Fatal("unavailable cache should fail before any network request")
		return nil, errors.New("unexpected network")
	})}
	a := model.Article{HTML: `<p>仍可阅读的正文</p><img src="https://example.com/picture.png">`, URL: "https://example.com/post"}
	refs := svc.References(a)
	if len(refs) != 1 || refs[0].Cached {
		t.Fatalf("references unavailable: %+v", refs)
	}
	for _, cacheOnly := range []bool{true, false} {
		if _, err = svc.Get(context.Background(), a, refs[0].ID, cacheOnly); !errors.Is(err, store.ErrMediaUnavailable) {
			t.Fatal(err)
		}
	}
}

func TestPixelLimitBeforeDecode(t *testing.T) {
	for _, dimensions := range [][2]uint32{{16385, 1}, {10000, 10000}} {
		data := picture()
		// Rewrite the PNG IHDR with a valid CRC: the decoder can inspect the
		// declared dimensions, but must not allocate that untrusted pixel grid.
		binary.BigEndian.PutUint32(data[16:20], dimensions[0])
		binary.BigEndian.PutUint32(data[20:24], dimensions[1])
		binary.BigEndian.PutUint32(data[29:33], crc32.ChecksumIEEE(data[12:29]))
		if _, err := Normalize("too-large", data); err == nil || !strings.Contains(err.Error(), "像素尺寸") {
			t.Fatalf("pixel guard did not reject dimensions %v: %v", dimensions, err)
		}
	}
}

func TestReferencesAndNormalization(t *testing.T) {
	refs := References(`<p><img src="/a.png" width="600" height="300"><img src="/a.png"><img src="http://example.com/plain.png"><img src="data:image/svg+xml,bad"><img src="https://user:pass@example.com/a"><img src="https://example.com:9000/a"></p>`, "https://example.com/post")
	if len(refs) != 1 || refs[0].URL != "https://example.com/a.png" || refs[0].Width != 600 {
		t.Fatalf("unexpected refs %+v", refs)
	}
	result, err := Normalize(refs[0].ID, picture())
	if err != nil {
		t.Fatal(err)
	}
	if result.Width != 1800 || result.Height != 900 || result.MIME != "image/png" {
		t.Fatalf("unexpected normalized image %+v", result)
	}
	for _, bad := range [][]byte{[]byte(`<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>`), []byte(`<html><img src=x></html>`), make([]byte, MaxBytes+1)} {
		if _, err := Normalize("bad", bad); err == nil {
			t.Fatal("untrusted/oversized image accepted")
		}
	}
}

func TestCacheOnlyAndUnlistedNeverUseNetwork(t *testing.T) {
	db, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc := New(db)
	calls := 0
	svc.client = &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(picture())), Header: make(http.Header)}, nil
	})}
	a := model.Article{HTML: `<img src="https://example.com/picture.png">`, URL: "https://example.com/post"}
	id := References(a.HTML, a.URL)[0].ID
	if _, err = svc.Get(context.Background(), a, id, true); !errors.Is(err, ErrNotCached) {
		t.Fatal(err)
	}
	if _, err = svc.Get(context.Background(), a, strings.Repeat("a", 64), false); !errors.Is(err, ErrUnlisted) {
		t.Fatal(err)
	}
	if calls != 0 {
		t.Fatal("cache-only or unlisted request reached network")
	}
	if _, err = svc.Get(context.Background(), a, id, false); err != nil {
		t.Fatal(err)
	}
	if _, err = svc.Get(context.Background(), a, id, true); err != nil {
		t.Fatal(err)
	}
	if calls != 1 {
		t.Fatalf("expected one fetch, got %d", calls)
	}
}
