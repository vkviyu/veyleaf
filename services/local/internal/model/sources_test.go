package model_test

import (
	"net/url"
	"testing"
	"time"

	"veyleaf.local/service/internal/model"
	"veyleaf.local/service/internal/publichttp"
)

func TestSourceCatalog(t *testing.T) {
	ids, urls := map[string]bool{}, map[string]bool{}
	for _, source := range model.Sources {
		u, err := url.Parse(source.FeedURL)
		if err != nil || !publichttp.AllowedURL(u) {
			t.Fatalf("invalid feed URL: %s", source.ID)
		}
		if ids[source.ID] || urls[source.FeedURL] || source.ID == "" {
			t.Fatalf("duplicate/missing source identity: %s", source.ID)
		}
		ids[source.ID], urls[source.FeedURL] = true, true
		if source.Name == "" || source.ShortName == "" || source.Category == "" || source.ContentNote == "" {
			t.Fatalf("incomplete presentation: %s", source.ID)
		}
		if source.Format != "rss" && source.Format != "atom" {
			t.Fatalf("unsupported format: %s", source.ID)
		}
		if source.NaiveTimeZone != "" {
			if _, err := time.LoadLocation(source.NaiveTimeZone); err != nil {
				t.Fatal(err)
			}
		}
	}
}
