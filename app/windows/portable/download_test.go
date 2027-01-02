package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func ranged(req *http.Request, body []byte) *http.Response {
	var a, b int
	if _, err := fmt.Sscanf(req.Header.Get("Range"), "bytes=%d-%d", &a, &b); err != nil {
		panic(err)
	}
	res := response(206, body[a:b+1])
	res.Header.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", a, b, len(body)))
	return res
}
func TestRangeRecovery(t *testing.T) {
	for _, mode := range []string{"cut", "restart", "expired", "stall", "ignored", "ignored-cut", "wrong", "failed", "cancel"} {
		t.Run(mode, func(t *testing.T) {
			m, _, r, body := fixture(t)
			half := len(body) / 2
			path := filepath.Join(m.root, "resume.zip.part")
			var saved bytes.Buffer
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			var calls []string
			client = &http.Client{Transport: roundtrip(func(req *http.Request) (*http.Response, error) {
				calls = append(calls, req.Header.Get("Range"))
				res := ranged(req, body)
				if len(calls) == 1 {
					switch mode {
					case "cut":
						res.Body = io.NopCloser(bytes.NewReader(body[:half]))
					case "expired":
						return response(403, nil), nil
					case "stall":
						<-req.Context().Done()
						return nil, req.Context().Err()
					case "ignored-cut":
						full := response(200, body)
						full.Body = io.NopCloser(bytes.NewReader(body[:half+3]))
						return full, nil
					case "ignored":
						return response(200, body), nil
					case "wrong":
						res.Header.Set("Content-Range", "bytes 0-8/9")
					case "cancel":
						cancel()
						return nil, ctx.Err()
					}
				}
				if mode == "failed" {
					return response(503, nil), nil
				}
				return res, nil
			})}
			if mode == "restart" {
				if err := os.WriteFile(path, body[:half], 0600); err != nil {
					t.Fatal(err)
				}
				_, err := r.fetch(ctx, path, "", func(string) {})
				got, e := os.ReadFile(path)
				if err != nil || e != nil || !bytes.Equal(got, body) || len(calls) != 1 || !strings.HasPrefix(calls[0], fmt.Sprintf("bytes=%d-", half)) {
					t.Fatal(err, e, calls)
				}
				return
			}
			if mode == "ignored" {
				saved.Write(body[:half])
			}
			d := download{r: r, out: &transfer{Writer: &saved, total: r.Size, done: int64(saved.Len()), show: func(string) {}}, chunk: int64(half + 1), idle: 100 * time.Millisecond}
			err := d.until(ctx, r.Size)
			if mode == "failed" || mode == "wrong" || mode == "cancel" {
				expected := 1
				if mode == "failed" {
					expected = 7
				}
				if err == nil || saved.Len() != 0 || len(calls) != expected {
					t.Fatal(err, calls)
				}
				return
			}
			if err != nil || !bytes.Equal(saved.Bytes(), body) {
				t.Fatal(err, calls)
			}
			if mode == "cut" && !strings.HasPrefix(calls[1], fmt.Sprintf("bytes=%d-", half)) {
				t.Fatal(calls)
			}
		})
	}
}
func TestPartialWithCatalogReuse(t *testing.T) {
	m, _, r, body := fixture(t)
	data := body[100:500]
	r.Spans = []span{{"History.asar", fmt.Sprintf("%x", sha256.Sum256(data)), 100, 400}}
	path := filepath.Join(m.root, "test.part")
	if err := os.WriteFile(path, body[:250], 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(m.current, "resources", "catalog", "History.asar"), data, 0600); err != nil {
		t.Fatal(err)
	}
	client = &http.Client{Transport: roundtrip(func(req *http.Request) (*http.Response, error) {
		if !strings.HasPrefix(req.Header.Get("Range"), "bytes=500-") {
			t.Fatal(req.Header)
		}
		return ranged(req, body), nil
	})}
	n, err := r.fetch(context.Background(), path, m.current, func(string) {})
	got, e := os.ReadFile(path)
	if n != 250 || err != nil || e != nil || !bytes.Equal(got, body) {
		t.Fatal(err, n, e)
	}
}
func TestRecoverIncompleteSlots(t *testing.T) {
	m, first, next, body := fixture(t)
	if err := os.Mkdir(m.next, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(m.next, "keep"), []byte("ok"), 0600); err != nil {
		t.Fatal(err)
	}
	client = &http.Client{Transport: roundtrip(func(req *http.Request) (*http.Response, error) { return ranged(req, body), nil })}
	if err := m.prepare(context.Background(), next, "", func(string) {}); err != nil {
		t.Fatal(err)
	}
	if err := m.activate(); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(m.current, receipt)); err != nil {
		t.Fatal(err)
	}
	if err := m.recover(); err != nil {
		t.Fatal(err)
	}
	prior, ok := installed(m.current)
	kept, _ := filepath.Glob(filepath.Join(m.root, "failed-Ready-*", "keep"))
	if !ok || prior.Version != first.Version || len(kept) != 1 {
		t.Fatal("failed to restore or preserve damaged slot")
	}
}

// Optional signed-out acceptance. Force a disconnect halfway through a
// real release, then check every byte against its signed digest.
func TestLiveResume(t *testing.T) {
	manifest := os.Getenv("TOPTICK_LIVE_RESUME")
	if manifest == "" {
		t.Skip("no public release specified")
	}
	raw, err := os.ReadFile(manifest)
	if err != nil {
		t.Fatal(err)
	}
	r, err := verified(raw)
	if err != nil {
		t.Fatal(err)
	}
	orig := client
	defer func() { client = orig }()
	cut, resumed := false, false
	client = &http.Client{CheckRedirect: allowed, Transport: roundtrip(func(req *http.Request) (*http.Response, error) {
		res, e := http.DefaultTransport.RoundTrip(req)
		if e != nil || res.StatusCode != 206 {
			return res, e
		}
		var a, b int64
		fmt.Sscanf(req.Header.Get("Range"), "bytes=%d-%d", &a, &b)
		if cut && a == r.Size/2 {
			resumed = true
		}
		if !cut && a < r.Size/2 && b >= r.Size/2 {
			cut = true
			res.Body = struct {
				io.Reader
				io.Closer
			}{io.LimitReader(res.Body, r.Size/2-a), res.Body}
		}
		return res, e
	})}
	h := sha256.New()
	d := download{r: r, out: &transfer{Writer: h, total: r.Size, show: func(s string) {
		if strings.Contains(s, "resuming") {
			t.Log(s)
		}
	}}, chunk: 32 << 20, idle: 45 * time.Second, backoff: time.Second}
	if err := d.until(context.Background(), r.Size); err != nil {
		t.Fatal(err)
	}
	if !cut || !resumed || fmt.Sprintf("%x", h.Sum(nil)) != r.SHA256 {
		t.Fatal(errors.New("resume or digest mismatch"))
	}
	t.Logf("verified %s %d bytes after cut at %d", r.Version, r.Size, r.Size/2)
}
func TestRedownloadAfterCorruptPartial(t *testing.T) {
	m, _, r, body := fixture(t)
	if err := os.WriteFile(filepath.Join(m.root, r.Version+".zip.part"), bytes.Repeat([]byte{0}, len(body)/2), 0600); err != nil {
		t.Fatal(err)
	}
	requests := 0
	client = &http.Client{Transport: roundtrip(func(req *http.Request) (*http.Response, error) {
		requests++
		return ranged(req, body), nil
	})}
	if err := m.prepare(context.Background(), r, "", func(string) {}); err != nil {
		t.Fatal(err)
	}
	if _, ok := installed(m.next); !ok || requests != 2 {
		t.Fatal("did not repair", requests)
	}
}
