package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"syscall"
)

// This one-way channel contains only presentation data. The launcher owns updates.
type updateStatus struct {
	Stage    string `json:"stage"`
	Version  string `json:"version,omitempty"`
	Progress *int   `json:"progress,omitempty"`
	Code     int    `json:"code,omitempty"`
}

func issue(err error) int {
	var network net.Error
	var path *os.PathError
	switch {
	case errors.Is(err, invalid):
		return 102
	case errors.Is(err, syscall.ENOSPC), errors.Is(err, syscall.Errno(112)), errors.Is(err, syscall.Errno(39)):
		return 103
	case errors.Is(err, os.ErrPermission), errors.As(err, &path):
		return 104
	case errors.Is(err, context.DeadlineExceeded), errors.As(err, &network), errors.Is(err, interrupted):
		return 101
	default:
		return 107
	}
}

func stepStatus(message, version string) updateStatus {
	stage := "verify"
	switch {
	case strings.HasPrefix(message, "Extracting"):
		stage = "prepare"
	case strings.HasPrefix(message, "Downloading"), strings.HasPrefix(message, "Connection"), strings.HasPrefix(message, "Saved download"):
		stage = "download"
	}
	state := updateStatus{Stage: stage, Version: version}
	var name string
	var pct int
	if _, e := fmt.Sscanf(message, "%s %d%%", &name, &pct); e == nil && pct >= 0 && pct <= 100 {
		state.Progress = &pct
	}
	return state
}

func (m *manager) report(s updateStatus) {
	if m.observe != nil {
		m.observe(s)
	}
}

func writeProgress(path string, s updateStatus) {
	b, err := json.Marshal(s)
	if err != nil {
		return
	}
	f, err := os.CreateTemp(filepath.Dir(path), "progress-*.tmp")
	if err != nil {
		return
	}
	defer os.Remove(f.Name())
	_, err = f.Write(b)
	if f.Close() == nil && err == nil {
		_ = os.Rename(f.Name(), path)
	}
}
