package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"
)

const homeName = "Toptick Personal Portable Files"
const receipt = "portable-release.json"

type settings struct {
	Disabled bool   `json:"disabled"`
	Next     int64  `json:"next"`
	Version  string `json:"version"`
	Status   string `json:"status"`
}
type manager struct {
	observe                           func(updateStatus)
	here, root, current, next, backup string
	prefs                             settings
}

func portable(here string) *manager {
	root := filepath.Join(here, homeName)
	return &manager{here: here, root: root, current: filepath.Join(root, "Current"), next: filepath.Join(root, "Ready"), backup: filepath.Join(root, "Previous")}
}
func (m *manager) readSettings() {
	b, err := os.ReadFile(filepath.Join(m.root, "checks.json"))
	if err == nil {
		_ = json.Unmarshal(b, &m.prefs)
	}
	m.applyPreference()
}

// Only the launcher writes checks.json. Consume the app's last switch change
// under the launcher lock, before either the Shift dialog or a network check.
func (m *manager) applyPreference() {
	path := filepath.Join(m.root, "automatic-next")
	st, err := os.Lstat(path)
	if err != nil || !st.Mode().IsRegular() || st.Size() < 2 || st.Size() > 3 {
		return
	}
	f, err := os.OpenInRoot(m.root, "automatic-next")
	if err != nil {
		return
	}
	value, err := io.ReadAll(io.LimitReader(f, 4))
	f.Close()
	if err != nil || (string(value) != "on" && string(value) != "off") {
		return
	}
	m.prefs.Disabled = string(value) == "off"
	// Honor the choice for this run even if a temporary file lock prevents
	// saving. Leave the request in place to retry on the next launch.
	if m.save(m.prefs.Version, "Settings saved", 0) == nil {
		os.Remove(path)
	}
}
func (m *manager) save(v, status string, wait time.Duration) error {
	m.prefs.Version = v
	m.prefs.Next = time.Now().Add(wait).Unix()
	m.prefs.Status = status
	b, _ := json.MarshalIndent(m.prefs, "", "  ")
	f, err := os.CreateTemp(m.root, "check-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(b); err != nil {
		f.Close()
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(m.root, "checks.json"))
}
func present(name string) bool { _, err := os.Lstat(name); return !os.IsNotExist(err) }
func installed(dir string) (release, bool) {
	st, err := os.Lstat(dir)
	if err != nil || !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
		return release{}, false
	}
	raw, err := os.ReadFile(filepath.Join(dir, receipt))
	if err != nil {
		return release{}, false
	}
	r, err := verified(raw)
	if err == nil {
		for _, span := range r.Spans {
			st, e := os.Lstat(filepath.Join(dir, "resources", "catalog", span.Name))
			if e != nil || !st.Mode().IsRegular() || st.Size() != span.Size {
				return release{}, false
			}
		}
	}
	return r, err == nil && hasApp(dir, r.Version)
}

// Only replace dedicated, signed portable slots. Downloads, arbitrary
// extracted folders and the Windows user profile are never update targets.
func discard(dir string) error {
	if !present(dir) {
		return nil
	}
	if _, ok := installed(dir); !ok {
		return errors.New("Unrecognized portable folder. Move it aside before retrying: " + dir)
	}
	return os.RemoveAll(dir)
}

// Preserve a damaged app slot for recovery. Never delete or follow an
// unrecognized directory, and never move the user's session store.
func (m *manager) quarantine(dir string) (string, error) {
	st, err := os.Lstat(dir)
	if err != nil || !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
		return "", invalid
	}
	name := filepath.Join(m.root, fmt.Sprintf("failed-%s-%d", filepath.Base(dir), time.Now().UnixNano()))
	return name, os.Rename(dir, name)
}
func (m *manager) clearSlot(dir string) error {
	if present(dir) {
		if _, ok := installed(dir); !ok {
			_, err := m.quarantine(dir)
			return err
		}
	}
	return discard(dir)
}
func (m *manager) prepare(ctx context.Context, r release, reuse string, show progress) error {
	if prior, ok := installed(m.next); ok && prior.number >= r.number {
		return nil
	}
	local := filepath.Join(m.here, zipName)
	part := filepath.Join(m.root, r.Version+".zip.part")
	tmp, err := os.MkdirTemp(m.root, "staging-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	f, err := os.Open(local)
	if err == nil {
		show("Checking the portable ZIP…")
		if !matches(f, r.Size, r.SHA256) {
			f.Close()
			f = nil
		}
	}
	resumed := false
	if f == nil {
		if st, e := os.Stat(part); e == nil {
			resumed = st.Size() > 0
		}
		show("Downloading Toptick from GitHub…")
		if _, err = r.fetch(ctx, part, reuse, show); err != nil {
			return err
		}
		f, err = os.Open(part)
		if err != nil {
			return err
		}
	}
	if resumed && !matches(f, r.Size, r.SHA256) {
		f.Close()
		if e := os.Remove(part); e != nil {
			return e
		}
		show("Saved download damaged · retrying with a fresh copy…")
		if _, err = r.fetch(ctx, part, reuse, show); err != nil {
			return err
		}
		if f, err = os.Open(part); err != nil {
			return err
		}
	}
	err = r.unpack(f, tmp, show)
	f.Close()
	if err == nil || errors.Is(err, invalid) {
		os.Remove(part)
	}
	if err != nil {
		return err
	}
	if err = m.clearSlot(m.next); err != nil {
		return err
	}
	return os.Rename(tmp, m.next)
}

// Same-drive directory renames keep the working app available across a failed swap.
func (m *manager) activate() error {
	candidate, ok := installed(m.next)
	if !ok {
		return invalid
	}
	prior, exists := installed(m.current)
	if exists {
		if candidate.number <= prior.number {
			return invalid
		}
		if err := m.clearSlot(m.backup); err != nil {
			return err
		}
		if err := os.Rename(m.current, m.backup); err != nil {
			return err
		}
	} else if present(m.current) {
		return invalid
	}
	if err := os.Rename(m.next, m.current); err != nil {
		if exists {
			if back := os.Rename(m.backup, m.current); back != nil {
				return errors.Join(err, back)
			}
		}
		return err
	}
	return nil
}
func (m *manager) rollback() error {
	if _, ok := installed(m.backup); !ok {
		return invalid
	}
	if present(m.current) {
		broken, err := m.quarantine(m.current)
		if err != nil {
			return err
		}
		if err = os.Rename(m.backup, m.current); err != nil {
			return errors.Join(err, os.Rename(broken, m.current))
		}
		return nil
	}
	return os.Rename(m.backup, m.current)
}
func (m *manager) recover() error {
	if _, ok := installed(m.current); ok {
		return nil
	}
	// A temporary sharing violation is not evidence that the slot is
	// damaged. Leave both the program and the rollback copy where they are.
	for _, name := range append([]string{receipt}, requiredFiles...) {
		f, err := os.OpenInRoot(m.current, name)
		if err == nil {
			f.Close()
		} else if !os.IsNotExist(err) {
			return err
		}
	}
	if _, ok := installed(m.backup); ok {
		return m.rollback()
	}
	if _, ok := installed(m.next); ok {
		return m.repair()
	}
	return nil
}

// Keep Current in place throughout a failed/offline download. Only move a
// damaged slot when the new copy is ready, and undo a failed rename.
func (m *manager) repair() error {
	if _, ok := installed(m.next); !ok {
		return invalid
	}
	if _, ok := installed(m.current); ok || !present(m.current) {
		return m.activate()
	}
	broken, err := m.quarantine(m.current)
	if err != nil {
		return err
	}
	if err = os.Rename(m.next, m.current); err != nil {
		return errors.Join(err, os.Rename(broken, m.current))
	}
	return nil
}

func (m *manager) initial(show progress) (release, error) {
	if err := m.recover(); err != nil {
		return release{}, err
	}
	if r, ok := installed(m.current); ok {
		return r, nil
	}
	r, err := verified(embedded)
	if err != nil {
		return release{}, err
	}
	if raw, e := os.ReadFile(filepath.Join(m.current, receipt)); e == nil {
		if saved, e := verified(raw); e == nil && saved.number > r.number {
			r = saved
		}
	}
	// A complete companion ZIP works even when disconnected on first launch.
	if !present(filepath.Join(m.here, zipName)) && !m.prefs.Disabled {
		show("Checking for the latest portable version…")
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		online, e := latest(ctx)
		cancel()
		if e == nil && online.number > r.number {
			r = online
		}
	}
	reuse := m.here
	extracted := filepath.Join(m.here, "Toptick-Portable-Windows-x64")
	if present(filepath.Join(extracted, "Toptick.exe")) {
		reuse = extracted
	}
	if err = m.prepare(context.Background(), r, reuse, show); err != nil {
		return release{}, err
	}
	if err = m.repair(); err != nil {
		return release{}, err
	}
	active, ok := installed(m.current)
	if !ok {
		return release{}, invalid
	}
	return active, nil
}

func (m *manager) due(current release) bool {
	wait := time.Until(time.Unix(m.prefs.Next, 0))
	return !m.prefs.Disabled && (m.prefs.Version != current.Version || wait <= 0 || wait > 24*time.Hour)
}
func (m *manager) check(ctx context.Context, current release) (result error) {
	if !m.due(current) {
		return nil
	}
	m.report(updateStatus{Stage: "checking", Version: current.Version})
	defer func() {
		if result != nil && ctx.Err() == nil {
			m.report(updateStatus{Stage: "error", Code: issue(result)})
		}
	}()
	r, err := latest(ctx)
	if err == nil && r.number > current.number {
		err = m.prepare(ctx, r, m.current, func(msg string) { m.report(stepStatus(msg, r.Version)) })
		if err == nil {
			m.report(updateStatus{Stage: "ready", Version: r.Version})
			return m.save(current.Version, "Ready on exit: "+r.Version, 0)
		}
	}
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		_ = m.save(current.Version, fmt.Sprintf("Check failed · TT-%d · Will retry", issue(err)), time.Hour)
		return err
	}
	m.report(updateStatus{Stage: "current", Version: current.Version})
	return m.save(current.Version, "Up to date", 24*time.Hour)
}

func (m *manager) background(ctx context.Context, current release, done chan<- struct{}) {
	defer close(done)
	timer := time.NewTicker(30 * time.Minute)
	defer timer.Stop()
	for {
		_ = m.check(ctx, current)
		if _, ready := installed(m.next); ready {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
	}
}
func (m *manager) finish(current release) error {
	// Never retire the last working copy if a file vanished during use.
	if running, ok := installed(m.current); !ok || running.Version != current.Version {
		return invalid
	}
	m.applyPreference()
	if !m.prefs.Disabled {
		if next, ready := installed(m.next); ready && next.number > current.number {
			if err := m.activate(); err != nil {
				_ = m.save(current.Version, "Update postponed · TT-105", 0)
				return err
			}
			return m.save(next.Version, "Updated on exit", 0)
		}
	}
	if _, ok := installed(m.backup); ok {
		_ = discard(m.backup)
	}
	return nil
}
