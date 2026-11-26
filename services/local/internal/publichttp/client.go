// Package publichttp owns outbound Internet access. It is intentionally separate
// from the loopback HTTPS connection used for the personal data service.
package publichttp

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"time"
)

func PublicAddress(addr netip.Addr) bool {
	a := addr.Unmap()
	if !a.IsGlobalUnicast() || a.IsPrivate() || a.IsLoopback() || a.IsLinkLocalUnicast() {
		return false
	}
	for _, prefix := range []string{"100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "240.0.0.0/4", "2001:db8::/32", "2002::/16", "64:ff9b::/96"} {
		if netip.MustParsePrefix(prefix).Contains(a) {
			return false
		}
	}
	return true
}

func AllowedURL(u *url.URL) bool {
	return u != nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && (u.Port() == "" || u.Port() == "443")
}

func NewClient(timeout time.Duration, sameHostRedirects bool) *http.Client {
	transport := &http.Transport{
		Proxy: nil, TLSHandshakeTimeout: 8 * time.Second, ResponseHeaderTimeout: 15 * time.Second,
		MaxIdleConns: 6, IdleConnTimeout: 60 * time.Second,
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(address)
			if err != nil {
				return nil, err
			}
			if port != "443" {
				return nil, errors.New("只允许公网 HTTPS 端口")
			}
			ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
			if err != nil {
				return nil, err
			}
			if len(ips) == 0 {
				return nil, errors.New("域名没有可用地址")
			}
			for _, ip := range ips {
				if !PublicAddress(ip) {
					return nil, errors.New("拒绝非公网地址")
				}
			}
			var last error
			for _, ip := range ips {
				// Connect to the checked address without another DNS lookup.
				conn, err := (&net.Dialer{Timeout: 6 * time.Second}).DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
				if err == nil {
					return conn, nil
				}
				last = err
			}
			return nil, last
		},
	}
	return &http.Client{Timeout: timeout, Transport: transport, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 4 || !AllowedURL(req.URL) {
			return errors.New("不允许此重定向")
		}
		if sameHostRedirects && req.URL.Host != via[0].URL.Host {
			return errors.New("来源重定向超出已审核域名")
		}
		return nil
	}}
}
