package feed

import (
	"net/netip"
	"strings"
	"testing"
	"time"

	"veyleaf.local/service/internal/model"
	"veyleaf.local/service/internal/publichttp"
)

func TestAtomAndRSS(t *testing.T) {
	source := model.Sources[0]
	atom := `<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>one</id><title>真实标题</title><link rel="self" href="ignore"/><link rel="alternate" href="/blog/one"/><published>2026-09-04T08:00:00+08:00</published><author><name>作者</name></author><content type="html">&lt;p&gt;中文正文&lt;/p&gt;</content></entry></feed>`
	a, err := Parse([]byte(atom), source, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if len(a) != 1 || a[0].Author != "作者" || a[0].HTML != "<p>中文正文</p>" || a[0].PublishedAt != "2026-09-04T00:00:00Z" || a[0].URL != "https://www.ruanyifeng.com/blog/one" {
		t.Fatalf("unexpected atom: %+v", a)
	}
	rss := `<rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><item><guid>one</guid><title>RSS</title><link>https://example.com/a</link><description>摘要</description><content:encoded><![CDATA[<p>全文</p>]]></content:encoded><pubDate>bad date</pubDate></item><item><guid>one</guid><title>Duplicate</title><link>https://example.com/a</link></item><item><title>Unsafe</title><link>javascript:alert(1)</link></item></channel></rss>`
	a, err = Parse([]byte(rss), source, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if len(a) != 1 || a[0].HTML != "<p>全文</p>" || a[0].ContentKind != "feed" || a[0].PublishedAt != "" {
		t.Fatalf("unexpected rss: %+v", a)
	}
}
func TestDescriptionNotClaimedAsFulltext(t *testing.T) {
	a, err := Parse([]byte(`<rss><channel><item><title>摘要</title><link>https://example.com/a</link><description>一段来源描述</description></item></channel></rss>`), model.Sources[0], time.Now())
	if err != nil || len(a) != 1 || a[0].ContentKind != "description" {
		t.Fatalf("%+v %v", a, err)
	}
}

func TestPublisherDateFormats(t *testing.T) {
	for _, tc := range []struct{ input, zone, want string }{
		{"2026-09-09 16:39:31  +0800", "", "2026-09-09T08:39:31Z"},
		{"2026-09-09 16:28", "Asia/Shanghai", "2026-09-09T08:28:00Z"},
		{"2026-09-09 16:28:15", "Asia/Shanghai", "2026-09-09T08:28:15Z"},
		{"2026-09-09 16:28", "", ""},
		{"2026-09-09 16:28", "Invalid/Timezone", ""},
		{"not a date", "Asia/Shanghai", ""},
		{"2026-09-09T16:28:00+09:00", "Asia/Shanghai", "2026-09-09T07:28:00Z"},
	} {
		if got := parseDate(tc.input, tc.zone); got != tc.want {
			t.Errorf("%q (%s): got %q, want %q", tc.input, tc.zone, got, tc.want)
		}
	}
}

func TestPublisherControlBytesRemainStrictXML(t *testing.T) {
	input := []byte("<rss><channel><item><title>真实来源</title><link>https://example.com/post</link><description><![CDATA[数值 1100\x1e1400，后续正文]]></description></item></channel></rss>")
	before := string(input)
	articles, err := Parse(input, model.Sources[0], time.Now())
	if err != nil || len(articles) != 1 || articles[0].Text != "数值 1100 1400，后续正文" {
		t.Fatalf("normalization failed: %+v %v", articles, err)
	}
	if string(input) != before {
		t.Fatal("normalizer mutated caller bytes")
	}
	for _, bad := range []string{"<!DOCTYPE\x1efeed SYSTEM \"file:///etc/passwd\"><feed/>", "<rss><channel>\x1e</rss>", "<feed><title>&unknown;</title></feed>"} {
		if _, err := Parse([]byte(bad), model.Sources[0], time.Now()); err == nil {
			t.Fatal("strict XML checks bypassed")
		}
	}
}
func TestXMLBounds(t *testing.T) {
	for _, input := range []string{
		`<!DOCTYPE feed SYSTEM "file:///etc/passwd"><feed/>`,
		strings.Repeat("<a>", 65) + strings.Repeat("</a>", 65),
		`<feed><entry></feed>`, `<html/>`, strings.Repeat("x", MaxBytes+1),
	} {
		if _, err := Parse([]byte(input), model.Sources[0], time.Now()); err == nil {
			t.Error("unsafe or unsupported XML accepted")
		}
	}
}
func TestPublicAddress(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "10.1.2.3", "192.168.1.1", "169.254.169.254", "100.64.0.1", "198.18.0.1", "::1", "::ffff:127.0.0.1", "fc00::1", "2001:db8::1", "64:ff9b::7f00:1"} {
		if publichttp.PublicAddress(netip.MustParseAddr(ip)) {
			t.Errorf("accepted nonpublic %s", ip)
		}
	}
	for _, ip := range []string{"1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"} {
		if !publichttp.PublicAddress(netip.MustParseAddr(ip)) {
			t.Errorf("rejected public %s", ip)
		}
	}
}
