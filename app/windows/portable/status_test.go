package main

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

func TestProgressPersistsOnlyDisplayData(t *testing.T) {
	path := filepath.Join(t.TempDir(), "progress-42.json")
	for _, row := range []struct {
		label, kind string
		percent     int
	}{
		{"Downloading   18%   ·   2 / 11 MB", "download", 18},
		{"Verifying Toptick…", "verify", -1},
		{"Extracting   95%   ·   19 / 20 MB", "prepare", 95},
		{"Connection interrupted · resuming at 40% (2/6)", "download", -1},
	} {
		s := stepStatus(row.label, "3.2.22-preview.1")
		writeProgress(path, s)
		data, err := os.ReadFile(path)
		var got updateStatus
		if err != nil || len(data) > 512 || json.Unmarshal(data, &got) != nil || got.Stage != row.kind {
			t.Fatalf("bad event %s", data)
		}
		if row.percent == -1 && got.Progress != nil || row.percent != -1 && (got.Progress == nil || *got.Progress != row.percent) {
			t.Fatal("incorrect progress", got)
		}
	}
}
func TestReadyOnlyAfterVerification(t *testing.T) {
	m, prior, next, body := fixture(t)
	var events []updateStatus
	m.observe = func(s updateStatus) { events = append(events, s) }
	client = &http.Client{Transport: roundtrip(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() == feed {
			return response(200, next.raw), nil
		}
		return response(200, body), nil
	})}
	if err := m.check(context.Background(), prior); err != nil {
		t.Fatal(err)
	}
	if events[0].Stage != "checking" || events[len(events)-1].Stage != "ready" {
		t.Fatalf("incomplete progress %v", events)
	}
	for _, s := range events[:len(events)-1] {
		if s.Stage == "ready" {
			t.Fatal("early ready")
		}
	}
	if issue(invalid) != 102 || issue(os.ErrPermission) != 104 || issue(interrupted) != 101 {
		t.Fatal("wrong recovery code")
	}
}
