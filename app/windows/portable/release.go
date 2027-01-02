package main

import (
	"archive/zip"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

//go:embed initial.json
var embedded []byte

const publicKey = "HXMeR2w9GvySUeqWokXLykVVkMIylMm108rAuW1DLj8="
const feed = "https://raw.githubusercontent.com/PopetoNM/Toptick/main/personal/Toptick-Portable.json"
const zipName = "Toptick-Portable-Windows-x64.zip"
const repo = "https://github.com/PopetoNM/Toptick/releases/download/windows-v"
const target = "Toptick.Personal.Portable.x64.v1"

var invalid = errors.New("Portable release verification failed")

type span struct {
	Name, SHA256 string
	Offset, Size int64
}
type release struct {
	Channel, Target, Version, SHA256 string
	Size, Unpacked                   int64
	Spans                            []span
	raw                              []byte
	number                           uint64
}

var versionRE = regexp.MustCompile(`^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})-preview\.(0|[1-9][0-9]{0,4})$`)

func versionNumber(v string) (uint64, error) {
	m := versionRE.FindStringSubmatch(v)
	if m == nil {
		return 0, invalid
	}
	var n uint64
	for _, str := range m[1:] {
		x, err := strconv.ParseUint(str, 10, 16)
		if err != nil {
			return 0, invalid
		}
		n = n<<16 | x
	}
	return n, nil
}

var key, _ = base64.StdEncoding.DecodeString(publicKey)

func verified(raw []byte) (r release, err error) {
	var e struct{ Payload, Signature []byte }
	if len(raw) > 16384 || json.Unmarshal(raw, &e) != nil || !ed25519.Verify(key, e.Payload, e.Signature) || json.Unmarshal(e.Payload, &r) != nil {
		return r, invalid
	}
	if r.Channel != "Toptick.Personal.Windows.x64.v1" || r.Target != target || r.Size <= 0 || r.Size >= 1<<31 || r.Unpacked <= 0 || r.Unpacked > 8<<30 || len(r.SHA256) != 64 {
		return r, invalid
	}
	var end int64
	for _, s := range r.Spans {
		if (s.Name != "History.asar" && s.Name != "Markets.asar") || s.Offset < end || s.Size <= 0 || s.Size > r.Size || s.Offset > r.Size-s.Size || len(s.SHA256) != 64 {
			return r, invalid
		}
		end = s.Offset + s.Size
	}
	r.raw = raw
	r.number, err = versionNumber(r.Version)
	return
}

func allowed(req *http.Request, via []*http.Request) error {
	u := req.URL
	if len(via) > 4 || u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return invalid
	}
	switch u.Hostname() {
	case "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com", "raw.githubusercontent.com":
		return nil
	}
	return invalid
}

var client = &http.Client{CheckRedirect: allowed}

func latest(ctx context.Context) (release, error) {
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", feed, nil)
	req.Header.Set("Cache-Control", "no-cache")
	res, err := client.Do(req)
	if err != nil {
		return release{}, errors.New("Could not reach GitHub")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return release{}, fmt.Errorf("Portable feed returned HTTP %d", res.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, 16385))
	if err != nil {
		return release{}, err
	}
	return verified(raw)
}

type progress func(string)
type transfer struct {
	io.Writer
	total   int64
	done    int64
	percent int
	show    progress
	stage   string
}

func (w *transfer) Write(p []byte) (int, error) {
	n, err := w.Writer.Write(p)
	w.done += int64(n)
	pct := int(100 * w.done / w.total)
	if pct != w.percent {
		w.percent = pct
		w.show(fmt.Sprintf("%s   %d%%   ·   %d / %d MB", w.stage, pct, w.done/1000000, w.total/1000000))
	}
	return n, err
}
func matches(f *os.File, size int64, sum string) bool {
	stat, err := f.Stat()
	if err != nil || !stat.Mode().IsRegular() || stat.Size() != size {
		return false
	}
	if _, err = f.Seek(0, 0); err != nil {
		return false
	}
	h := sha256.New()
	_, err = io.Copy(h, f)
	return err == nil && hex.EncodeToString(h.Sum(nil)) == sum
}

func (r release) fetch(ctx context.Context, path, reuse string, show progress) (int64, error) {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	pos, err := f.Seek(0, io.SeekEnd)
	if err != nil {
		return 0, err
	}
	if pos > r.Size {
		if err = f.Truncate(0); err != nil {
			return 0, err
		}
		pos, err = f.Seek(0, 0)
		if err != nil {
			return 0, err
		}
	}
	out := &transfer{f, r.Size, pos, -1, show, "Downloading"}
	d := download{r: r, out: out, chunk: 32 << 20, idle: 45 * time.Second, backoff: time.Second}
	var reused int64
	for _, s := range r.Spans {
		if reuse == "" || pos >= s.Offset+s.Size {
			continue
		}
		local, err := os.Open(filepath.Join(reuse, "resources", "catalog", s.Name))
		if err != nil {
			continue
		}
		show("Checking local history…")
		if !matches(local, s.Size, s.SHA256) {
			local.Close()
			continue
		}
		if pos < s.Offset {
			err = d.until(ctx, s.Offset)
			if err != nil {
				local.Close()
				return reused, err
			}
			pos = s.Offset
		}
		n := s.Offset + s.Size - pos
		_, err = io.CopyN(out, io.NewSectionReader(local, pos-s.Offset, n), n)
		local.Close()
		if err != nil {
			return reused, err
		}
		pos += n
		reused += n
	}
	err = d.until(ctx, r.Size)
	if err != nil {
		return reused, err
	}
	return reused, f.Sync()
}

func (r release) unpack(f *os.File, dest string, show progress) error {
	show("Verifying Toptick…")
	if !matches(f, r.Size, r.SHA256) {
		return invalid
	}
	z, err := zip.NewReader(f, r.Size)
	if err != nil {
		return err
	}
	if len(z.File) > 10000 {
		return invalid
	}
	root, err := os.OpenRoot(dest)
	if err != nil {
		return err
	}
	defer root.Close()
	var written int64
	extract := &transfer{total: r.Unpacked, percent: -1, show: show, stage: "Extracting"}
	for _, file := range z.File {
		if !file.Mode().IsRegular() || file.UncompressedSize64 > uint64(r.Unpacked-written) || strings.ContainsAny(file.Name, ":\\") {
			return invalid
		}
		name, err := filepath.Localize(file.Name)
		if err != nil {
			return invalid
		}
		if err = root.MkdirAll(filepath.Dir(name), 0700); err != nil {
			return err
		}
		input, err := file.Open()
		if err != nil {
			return err
		}
		output, err := root.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			input.Close()
			return err
		}
		extract.Writer = output
		size, e := io.Copy(extract, input)
		input.Close()
		closed := output.Close()
		if e != nil {
			return e
		}
		if closed != nil {
			return closed
		}
		written += size

	}
	if written != r.Unpacked || !hasApp(dest, r.Version) {
		return invalid
	}
	return os.WriteFile(filepath.Join(dest, "portable-release.json"), r.raw, 0600)
}

// Source and notices must survive every portable update and rollback.
var requiredFiles = []string{
	"Toptick.exe", "ffmpeg.dll", "LICENSE", "LICENSES.chromium.html",
	"resources/catalog/History.asar", "resources/catalog/Markets.asar",
	"resources/app/package.json", "resources/app/entry.cjs", "resources/app/Toptick-source.zip",
	"resources/app/Studio/LICENSES.txt", "resources/app/Studio/media/Car-Credits.txt",
	"resources/tools/ffmpeg.exe", "resources/tools/FFmpeg-LICENSE.txt",
	"resources/tools/source/ffmpeg-9.1.tar.xz", "resources/tools/source/build.sh",
}

func hasApp(folder, v string) bool {
	manifest, err := os.ReadFile(filepath.Join(folder, "resources", "app", "package.json"))
	var app struct{ Version, Main string }
	if err != nil || json.Unmarshal(manifest, &app) != nil || app.Version != v || app.Main != "entry.cjs" {
		return false
	}
	for _, f := range requiredFiles {
		if st, e := os.Lstat(filepath.Join(folder, f)); e != nil || !st.Mode().IsRegular() || st.Size() == 0 {
			return false
		}
	}
	return true
}
