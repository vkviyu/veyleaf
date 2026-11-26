package feed

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/xml"
	"errors"
	"html"
	"io"
	"net/url"
	"regexp"
	"strings"
	"time"
	_ "time/tzdata" // Reviewed timezone-less source dates must not depend on host configuration.

	"veyleaf.local/service/internal/model"
)

const MaxBytes = 5 << 20

type textContent struct {
	Type  string `xml:"type,attr"`
	Text  string `xml:",chardata"`
	Inner string `xml:",innerxml"`
}
type entry struct {
	Title string `xml:"title"`
	ID    string `xml:"id"`
	GUID  string `xml:"guid"`
	Links []struct {
		Href string `xml:"href,attr"`
		Rel  string `xml:"rel,attr"`
		Text string `xml:",chardata"`
	} `xml:"link"`
	Published   string      `xml:"published"`
	Updated     string      `xml:"updated"`
	PubDate     string      `xml:"pubDate"`
	Author      string      `xml:"author>name"`
	Creator     string      `xml:"creator"`
	Content     textContent `xml:"content"`
	Encoded     string      `xml:"encoded"`
	Description string      `xml:"description"`
	Summary     textContent `xml:"summary"`
}
type document struct {
	XMLName xml.Name
	Entries []entry `xml:"entry"`
	Items   []entry `xml:"channel>item"`
}

func Parse(data []byte, source model.Source, now time.Time) ([]model.Article, error) {
	if len(data) > MaxBytes {
		return nil, errors.New("订阅内容超过 5 MiB 上限")
	}
	data = normalizeXMLControls(data)
	// Validate the entire stream before unmarshalling. encoding/xml never resolves
	// external entities; explicitly reject DTDs and excessive nesting as well.
	d := xml.NewDecoder(bytes.NewReader(data))
	depth := 0
	for {
		t, err := d.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, errors.New("订阅 XML 无法解析")
		}
		switch t.(type) {
		case xml.Directive:
			return nil, errors.New("不允许 XML DTD 或指令")
		case xml.StartElement:
			depth++
			if depth > 64 {
				return nil, errors.New("XML 嵌套过深")
			}
		case xml.EndElement:
			depth--
		}
	}
	var doc document
	if err := xml.Unmarshal(data, &doc); err != nil {
		return nil, err
	}
	if doc.XMLName.Local != "feed" && doc.XMLName.Local != "rss" {
		return nil, errors.New("不支持的订阅格式")
	}
	items := doc.Entries
	if doc.XMLName.Local == "rss" {
		items = doc.Items
	}
	articles := make([]model.Article, 0, len(items))
	seen := map[string]bool{}
	for _, e := range items {
		if len(articles) == 100 {
			break
		}
		link := ""
		for _, l := range e.Links {
			if l.Rel == "alternate" || l.Rel == "" {
				link = first(l.Href, l.Text)
				break
			}
		}
		base, _ := url.Parse(source.Homepage)
		u, err := url.Parse(link)
		if err != nil || link == "" {
			continue
		}
		u = base.ResolveReference(u)
		if (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || u.User != nil {
			continue
		}
		identity := first(e.ID, e.GUID, u.String())
		id := hash(source.ID + "\x00" + identity)[:24]
		if seen[id] || strings.TrimSpace(e.Title) == "" {
			continue
		}
		seen[id] = true
		body, kind := content(e.Content), "feed"
		if body == "" {
			body = e.Encoded
		}
		if body == "" {
			body, kind = first(e.Description, content(e.Summary)), "description"
		}
		plain := PlainText(body)
		runes := []rune(plain)
		excerpt := runes
		if len(excerpt) > 120 {
			excerpt = excerpt[:120]
		}
		articles = append(articles, model.Article{
			ID: id, SourceID: source.ID, Title: PlainText(e.Title), URL: u.String(),
			Author: first(e.Author, e.Creator), PublishedAt: parseDate(first(e.Published, e.PubDate, e.Updated), source.NaiveTimeZone),
			DiscoveredAt: now.UTC().Format(time.RFC3339), HTML: body, Text: plain,
			Excerpt: string(excerpt), CharacterCount: len(runes), ContentKind: kind, Revision: hash(body),
		})
	}
	if len(items) > 0 && len(articles) == 0 {
		return nil, errors.New("订阅中没有可用的文章链接")
	}
	return articles, nil
}

// Some publisher descriptions contain copied C0 control bytes (observed: 36kr
// U+001E). Replace only XML-forbidden ASCII controls with a space, preserving
// word/number separation. Do not relax XML syntax, entities, UTF-8 or DTD checks.
func normalizeXMLControls(data []byte) []byte {
	var cleaned []byte
	for i, b := range data {
		if b < 0x20 && b != '\t' && b != '\n' && b != '\r' {
			if cleaned == nil {
				cleaned = bytes.Clone(data)
			}
			cleaned[i] = ' '
		}
	}
	if cleaned != nil {
		return cleaned
	}
	return data
}

func content(c textContent) string {
	if c.Type == "xhtml" {
		return c.Inner
	}
	if c.Type == "text" && c.Text != "" {
		return "<p>" + html.EscapeString(c.Text) + "</p>"
	}
	return c.Text
}
func first(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
func hash(s string) string { sum := sha256.Sum256([]byte(s)); return hex.EncodeToString(sum[:]) }
func parseDate(s, naiveTimeZone string) string {
	s = strings.Join(strings.Fields(s), " ")
	for _, layout := range []string{time.RFC3339Nano, time.RFC1123Z, time.RFC1123, time.RFC822Z, time.RFC822, "2006-01-02 15:04:05 -0700", "2006-01-02"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC().Format(time.RFC3339)
		}
	}
	// Do not interpret every unzoned feed timestamp in the user's local zone.
	// Only a reviewed per-source rule may supply the missing timezone.
	if naiveTimeZone != "" {
		if location, err := time.LoadLocation(naiveTimeZone); err == nil {
			for _, layout := range []string{"2006-01-02 15:04:05", "2006-01-02 15:04"} {
				if t, err := time.ParseInLocation(layout, s, location); err == nil {
					return t.UTC().Format(time.RFC3339)
				}
			}
		}
	}
	return "" // Unknown time is not replaced with the fetch time.
}

// PlainText is only a search/excerpt transform. It is NOT an HTML sanitizer.
var tags = regexp.MustCompile(`<[^>]*>`)

func PlainText(s string) string {
	return strings.Join(strings.Fields(html.UnescapeString(tags.ReplaceAllString(s, " "))), " ")
}
