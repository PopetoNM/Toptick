package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestLiveArchive(t *testing.T) {
	base := os.Getenv("TOPTICK_VERIFY_PORTABLE")
	if base == "" {
		t.Skip("no local catalogue")
	}
	r, err := verified(embedded)
	if err != nil {
		t.Fatal(err)
	}
	fdir := t.TempDir()
	zip := filepath.Join(fdir, zipName)
	show := func(string) {}
	reused, err := r.fetch(context.Background(), zip, base, show)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("reused %d bytes, network %d", reused, r.Size-reused)
	if len(r.Spans) != 2 || r.Spans[0].Name == r.Spans[1].Name {
		t.Fatal("expected both catalogues")
	}
	if want := r.Spans[0].Size + r.Spans[1].Size; reused != want {
		t.Fatalf("catalogue reuse %d, want %d", reused, want)
	}
	f, err := os.Open(zip)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if e := r.unpack(f, t.TempDir(), show); e != nil {
		t.Fatal(e)
	}
}
func TestSignatureAndOrder(t *testing.T) {
	if _, err := verified(embedded); err != nil {
		t.Fatal(err)
	}
	bad := append([]byte(nil), embedded...)
	bad[30] ^= 1
	if _, err := verified(bad); err == nil {
		t.Fatal("accepted corrupt release")
	}
	for _, v := range []string{"3.2.7-preview.2/", "3.2.7-preview.00", "3.2.7", "70000.0.0-preview.1"} {
		if _, e := versionNumber(v); e == nil {
			t.Fatal(v)
		}
	}
	a, _ := versionNumber("3.2.7-preview.10")
	b, _ := versionNumber("3.2.7-preview.2")
	if a <= b {
		t.Fatal("ordering")
	}
}
