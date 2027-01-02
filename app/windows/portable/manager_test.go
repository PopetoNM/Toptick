package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type roundtrip func(*http.Request) (*http.Response, error)

func (f roundtrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func response(code int, body []byte) *http.Response {
	return &http.Response{StatusCode: code, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(body)), ContentLength: int64(len(body))}
}
func fakeRelease(t *testing.T, private ed25519.PrivateKey, v string) (release, []byte) {
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	var size int64
	for _, f := range requiredFiles {
		src := f
		if strings.HasSuffix(f, "package.json") {
			src = fmt.Sprintf(`{"version":%q,"main":"entry.cjs"}`, v)
		}
		w, e := z.Create(f)
		if e != nil {
			t.Fatal(e)
		}
		_, e = io.WriteString(w, src)
		if e != nil {
			t.Fatal(e)
		}
		size += int64(len(src))
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(b.Bytes())
	raw, _ := json.Marshal(release{Channel: "Toptick.Personal.Windows.x64.v1", Target: target, Version: v, Size: int64(b.Len()), Unpacked: size, SHA256: hex.EncodeToString(sum[:])})
	data, _ := json.Marshal(map[string][]byte{"payload": raw, "signature": ed25519.Sign(private, raw)})
	r, e := verified(data)
	if e != nil {
		t.Fatal(e)
	}
	return r, b.Bytes()
}
func fixture(t *testing.T) (*manager, release, release, []byte) {
	orig := key
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	key = pub
	before := client
	t.Cleanup(func() { key = orig; client = before })
	prior, first := fakeRelease(t, priv, "3.2.7-preview.1")
	next, body := fakeRelease(t, priv, "3.2.7-preview.2")
	m := portable(t.TempDir())
	if err := os.MkdirAll(m.root, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(m.here, zipName), first, 0600); err != nil {
		t.Fatal(err)
	}
	if err := m.prepare(context.Background(), prior, "", func(string) {}); err != nil {
		t.Fatal(err)
	}
	if err := m.activate(); err != nil {
		t.Fatal(err)
	}
	return m, prior, next, body
}
func TestUpdateOnExitAndRecovery(t *testing.T) {
	m, prior, next, body := fixture(t)
	requests := 0
	client = &http.Client{Transport: roundtrip(func(req *http.Request) (*http.Response, error) {
		requests++
		switch req.URL.String() {
		case feed:
			return response(200, next.raw), nil
		case repo + next.Version + "/" + zipName:
			return response(200, body), nil
		}
		return nil, invalid
	})}
	if err := m.check(context.Background(), prior); err != nil {
		t.Fatal(err)
	}
	if r, _ := installed(m.current); r.Version != prior.Version {
		t.Fatal("replaced active app")
	}
	if r, _ := installed(m.next); r.Version != next.Version {
		t.Fatal("did not stage")
	}
	if err := m.finish(prior); err != nil {
		t.Fatal(err)
	}
	if r, _ := installed(m.current); r.Version != next.Version {
		t.Fatal("update not applied")
	}
	if err := m.check(context.Background(), next); err != nil {
		t.Fatal(err)
	}
	if m.due(next) || requests != 3 {
		t.Fatal("unexpected checks", requests)
	}
	if err := m.rollback(); err != nil {
		t.Fatal(err)
	}
	if r, _ := installed(m.current); r.Version != prior.Version {
		t.Fatal("rollback failed")
	}
	if err := os.Rename(m.current, m.backup); err != nil {
		t.Fatal(err)
	}
	if err := m.recover(); err != nil {
		t.Fatal(err)
	}
	if r, _ := installed(m.current); r.Version != prior.Version {
		t.Fatal("interrupted rename")
	}
}
func TestRejectDamagedDownloadAndRetry(t *testing.T) {
	m, prior, next, body := fixture(t)
	body[13] ^= 1
	client = &http.Client{Transport: roundtrip(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() == feed {
			return response(200, next.raw), nil
		}
		return response(200, body), nil
	})}
	if err := m.check(context.Background(), prior); err == nil {
		t.Fatal("accepted damaged archive")
	}
	if m.due(prior) || present(m.next) {
		t.Fatal("failed to back off")
	}
	if r, _ := installed(m.current); r.Version != prior.Version {
		t.Fatal("lost prior")
	}
}
func TestPortablePreferenceAndOffline(t *testing.T) {
	m, prior, _, _ := fixture(t)
	m.prefs.Disabled = true
	if err := m.save(prior.Version, "paused", 0); err != nil {
		t.Fatal(err)
	}
	fresh := portable(m.here)
	fresh.readSettings()
	if fresh.due(prior) {
		t.Fatal("disabled preference lost")
	}
	fresh.prefs.Disabled = false
	client = &http.Client{Transport: roundtrip(func(*http.Request) (*http.Response, error) { return nil, invalid })}
	if fresh.check(context.Background(), prior) == nil || fresh.due(prior) {
		t.Fatal("offline behavior")
	}
	if e := fresh.save(prior.Version, "expired", -time.Hour); e != nil || !fresh.due(prior) {
		t.Fatal("did not retry")
	}
	if _, err := fresh.initial(func(string) { t.Fatal("network on offline start") }); err != nil {
		t.Fatal(err)
	}
}
func TestNotOwnedAndDowngrade(t *testing.T) {
	m, prior, _, _ := fixture(t)
	if err := m.prepare(context.Background(), prior, "", func(string) {}); err != nil {
		t.Fatal(err)
	}
	if m.activate() == nil {
		t.Fatal("accepted same version")
	}
	if err := os.Remove(filepath.Join(m.next, receipt)); err != nil {
		t.Fatal(err)
	}
	if discard(m.next) == nil || !present(m.next) {
		t.Fatal("removed unrelated files")
	}
}

func TestNextLaunchPreference(t *testing.T) {
	m := portable(t.TempDir())
	if err := os.Mkdir(m.root, 0700); err != nil {
		t.Fatal(err)
	}
	const version = "3.2.37-preview.1"
	if err := m.save(version, "Up to date", 24*time.Hour); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(m.root, "automatic-next")
	for _, value := range []string{"off", "on"} {
		if err := os.WriteFile(path, []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
		active := portable(m.here)
		active.readSettings()
		if present(path) || active.prefs.Disabled != (value == "off") || active.prefs.Version != version {
			t.Fatalf("preference %s wasn't consumed correctly: %+v", value, active.prefs)
		}
		fresh := portable(m.here)
		fresh.readSettings()
		if fresh.prefs != active.prefs || fresh.due(release{Version: version}) != (value == "on") {
			t.Fatalf("unexpected schedule after %s: %+v", value, fresh.prefs)
		}
	}
}

func TestIgnoreMalformedPreferences(t *testing.T) {
	m := portable(t.TempDir())
	if err := os.Mkdir(m.root, 0700); err != nil {
		t.Fatal(err)
	}
	m.prefs.Disabled = true
	if err := m.save("3.2.37-preview.1", "Disabled", 0); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(m.root, "automatic-next")
	for _, value := range []string{"", "ON", "on\n", "on and check"} {
		if err := os.WriteFile(path, []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
		fresh := portable(m.here)
		fresh.readSettings()
		if fresh.prefs != m.prefs {
			t.Fatalf("invalid value %q changed settings", value)
		}
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(m.here, "other")
	if err := os.WriteFile(target, []byte("on"), 0600); err != nil {
		t.Fatal(err)
	}
	if os.Symlink(target, path) == nil {
		fresh := portable(m.here)
		fresh.readSettings()
		if fresh.prefs != m.prefs || !present(target) {
			t.Fatal("followed a symlink")
		}
	}
}

func TestOfflineRepairPreservesCurrentUntilReady(t *testing.T) {
	m, _, next, body := fixture(t)
	if err := os.Remove(filepath.Join(m.current, receipt)); err != nil {
		t.Fatal(err)
	}
	if err := m.recover(); err != nil {
		t.Fatal(err)
	}
	if m.repair() == nil {
		t.Fatal("no verified replacement")
	}
	for _, file := range []string{"Toptick.exe", "resources/app/package.json", "resources/catalog/History.asar"} {
		if !present(filepath.Join(m.current, file)) {
			t.Fatal("moved app before a replacement was ready", file)
		}
	}
	if err := os.WriteFile(filepath.Join(m.here, zipName), body, 0600); err != nil {
		t.Fatal(err)
	}
	if err := m.prepare(context.Background(), next, "", func(string) {}); err != nil {
		t.Fatal(err)
	}
	if err := m.recover(); err != nil {
		t.Fatal(err)
	}
	kept, _ := filepath.Glob(filepath.Join(m.root, "failed-Current-*", "Toptick.exe"))
	if got, ok := installed(m.current); !ok || got.Version != next.Version || len(kept) != 1 {
		t.Fatal("repair lost a slot")
	}
}

func TestDailyChecksLeavePortableInPlace(t *testing.T) {
	m, prior, _, _ := fixture(t)
	requests := 0
	client = &http.Client{Transport: roundtrip(func(req *http.Request) (*http.Response, error) {
		requests++
		if req.URL.String() != feed {
			t.Fatal("downloaded same version")
		}
		return response(200, prior.raw), nil
	})}
	exe := filepath.Join(m.current, "Toptick.exe")
	original, err := os.Stat(exe)
	if err != nil {
		t.Fatal(err)
	}
	for day := 0; day < 14; day++ {
		m.prefs.Next = 0
		if err := m.check(context.Background(), prior); err != nil {
			t.Fatal(err)
		}
		if err := m.finish(prior); err != nil {
			t.Fatal(err)
		}
		m = portable(m.here)
		m.readSettings()
		if err := m.check(context.Background(), prior); err != nil {
			t.Fatal(err)
		}
		current, err := os.Stat(exe)
		if err != nil || !os.SameFile(original, current) || requests != day+1 || present(m.next) {
			t.Fatal("unexpected change on day", day)
		}
	}
}

func TestNeverDropBackupWhenCurrentFailsAtExit(t *testing.T) {
	m, prior, next, body := fixture(t)
	if err := os.WriteFile(filepath.Join(m.here, zipName), body, 0600); err != nil {
		t.Fatal(err)
	}
	if err := m.prepare(context.Background(), next, "", func(string) {}); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(m.root, "automatic-next"), []byte("off"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := m.finish(prior); err != nil || !present(m.next) {
		t.Fatal("disabled preference ignored", err)
	}
	if err := m.activate(); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(m.current, "Toptick.exe")); err != nil {
		t.Fatal(err)
	}
	if m.finish(next) == nil {
		t.Fatal("retired backup after failed launch")
	}
	if err := m.recover(); err != nil {
		t.Fatal(err)
	}
	if got, ok := installed(m.current); !ok || got.Version != prior.Version {
		t.Fatal("missing recovery copy")
	}
}
