// checkfeeds probes publisher feeds through the production fetcher without
// writing to the personal database. Usage: go run ./cmd/checkfeeds HTTPS_URL...
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"sort"
	"sync"
	"time"

	"veyleaf.local/service/internal/feed"
	"veyleaf.local/service/internal/model"
)

type report struct {
	URL              string         `json:"url"`
	Count            int            `json:"count"`
	MedianCharacters int            `json:"medianCharacters"`
	Latest           string         `json:"latest"`
	Kinds            map[string]int `json:"kinds"`
	Titles           []string       `json:"titles"`
	Error            string         `json:"error,omitempty"`
}

func main() {
	urls := os.Args[1:]
	if len(urls) == 0 {
		for _, source := range model.Sources {
			urls = append(urls, source.FeedURL)
		}
	}
	results := make([]report, len(urls))
	var wg sync.WaitGroup
	limit := make(chan struct{}, 4)
	for i, raw := range urls {
		wg.Go(func() {
			limit <- struct{}{}
			defer func() { <-limit }()
			r := report{URL: raw, Kinds: map[string]int{}, Titles: []string{}}
			defer func() { results[i] = r }()
			u, err := url.Parse(raw)
			if err != nil {
				r.Error = err.Error()
				return
			}
			ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
			defer cancel()
			source := model.Source{ID: u.Hostname(), Homepage: u.Scheme + "://" + u.Host + "/", FeedURL: raw}
			for _, registered := range model.Sources {
				if registered.FeedURL == raw {
					source = registered
					break
				}
			}
			result, err := feed.NewFetcher().Fetch(ctx, source)
			if err != nil {
				r.Error = err.Error()
				return
			}
			lengths := []int{}
			for _, a := range result.Articles {
				r.Count++
				r.Kinds[a.ContentKind]++
				lengths = append(lengths, a.CharacterCount)
				if a.PublishedAt > r.Latest {
					r.Latest = a.PublishedAt
				}
				if len(r.Titles) < 2 {
					r.Titles = append(r.Titles, a.Title)
				}
			}
			sort.Ints(lengths)
			if len(lengths) > 0 {
				r.MedianCharacters = lengths[len(lengths)/2]
			}
		})
	}
	wg.Wait()
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(results); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
