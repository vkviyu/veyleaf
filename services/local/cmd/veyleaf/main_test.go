package main

import (
	"crypto/x509"
	"encoding/pem"
	"testing"
)

func TestEphemeralCertificateChain(t *testing.T) {
	cert, caPEM, err := certificate()
	if err != nil {
		t.Fatal(err)
	}
	leaf, err := x509.ParseCertificate(cert.Certificate[0])
	if err != nil {
		t.Fatal(err)
	}
	caBlock, _ := pem.Decode(caPEM)
	root, err := x509.ParseCertificate(caBlock.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	if !root.IsCA || leaf.IsCA {
		t.Fatal("expected separate root and leaf certificates")
	}
	pool := x509.NewCertPool()
	pool.AddCert(root)
	if _, err = leaf.Verify(x509.VerifyOptions{Roots: pool, DNSName: "127.0.0.1"}); err != nil {
		t.Fatal(err)
	}
	if _, err = leaf.Verify(x509.VerifyOptions{Roots: pool, DNSName: "example.com"}); err == nil {
		t.Fatal("certificate valid for unexpected host")
	}
}
