package main

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var user32 = windows.NewLazySystemDLL("user32.dll")

func ptr(s string) *uint16 { return windows.StringToUTF16Ptr(s) }
func message(s string, style uint32) int32 {
	n, _ := windows.MessageBox(0, ptr(s), ptr("Toptick Portable"), style)
	return n
}

// A native progress window is only needed during the first extraction.
type statusWindow struct{ frame, label, bar uintptr }

func window(className, title string, style uintptr, x, y, w, h, parent uintptr) uintptr {
	window, _, _ := user32.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(ptr(className))), uintptr(unsafe.Pointer(ptr(title))), style, x, y, w, h, parent, 0, 0, 0)
	return window
}
func (ui *statusWindow) open() {
	user32.NewProc("SetProcessDPIAware").Call()
	width, _, _ := user32.NewProc("GetSystemMetrics").Call(0)
	height, _, _ := user32.NewProc("GetSystemMetrics").Call(1)
	windows.NewLazySystemDLL("comctl32.dll").NewProc("InitCommonControls").Call()
	ui.frame = window("STATIC", "Toptick Portable", 0x90c00000, (width-484)/2, (height-148)/2, 484, 148, 0)
	if ui.frame == 0 {
		return
	}
	ui.label = window("STATIC", "Preparing Toptick…", 0x50000201, 10, 12, 456, 40, ui.frame)
	ui.bar = window("msctls_progress32", "", 0x50000008, 28, 64, 420, 9, ui.frame)
	user32.NewProc("SendMessageW").Call(ui.bar, 0x040a, 1, 45)

}
func (ui *statusWindow) show(s string) {
	if ui.label != 0 {
		var stage string
		var pct int
		if _, e := fmt.Sscanf(s, "%s %d%%", &stage, &pct); e == nil {
			user32.NewProc("SendMessageW").Call(ui.bar, 0x040a, 0, 0)
			user32.NewProc("SetWindowLongW").Call(ui.bar, ^uintptr(15), 0x50000000)
			user32.NewProc("SendMessageW").Call(ui.bar, 0x0402, uintptr(pct), 0)
		} else {
			user32.NewProc("SetWindowLongW").Call(ui.bar, ^uintptr(15), 0x50000008)
			user32.NewProc("SendMessageW").Call(ui.bar, 0x040a, 1, 45)
		}

		user32.NewProc("SetWindowTextW").Call(ui.label, uintptr(unsafe.Pointer(ptr(s))))
	}
}
func (ui *statusWindow) close() {
	if ui.frame != 0 {
		user32.NewProc("DestroyWindow").Call(ui.frame)
	}
}
func (m *manager) firstStart() (release, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	var ui statusWindow
	ui.open()
	defer ui.close()
	type result struct {
		r   release
		err error
	}
	done := make(chan result, 1)
	messages := make(chan string, 1)
	go func() {
		r, e := m.initial(func(s string) {
			select {
			case messages <- s:
			default:
			}
		})
		done <- result{r, e}
	}()
	tick := time.NewTicker(60 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case msg := <-messages:
			ui.show(msg)
		case v := <-done:
			return v.r, v.err
		case <-tick.C:
			var msg [64]byte
			for {
				p := uintptr(unsafe.Pointer(&msg[0]))
				ok, _, _ := user32.NewProc("PeekMessageW").Call(p, 0, 0, 0, 1)
				if ok == 0 {
					break
				}
				user32.NewProc("TranslateMessage").Call(p)
				user32.NewProc("DispatchMessageW").Call(p)
			}
		}
	}
}
func (m *manager) run(current release) error {
	p := exec.Command(filepath.Join(m.current, "Toptick.exe"))
	p.Dir = m.current
	auto := "on"
	if m.prefs.Disabled {
		auto = "off"
	}
	p.Env = append(os.Environ(), "TOPTICK_PORTABLE_START=1", "TOPTICK_PORTABLE_AUTO="+auto)
	start := time.Now()
	err := p.Start()
	if err == nil {
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		progressFile := filepath.Join(m.root, fmt.Sprintf("progress-%d.json", p.Process.Pid))
		defer os.Remove(progressFile)
		m.observe = func(s updateStatus) { writeProgress(progressFile, s) }
		go m.background(ctx, current, done)
		err = p.Wait()
		cancel()
		<-done
		if err == nil {
			// A second-instance exit or a failed renderer startup must not
			// discard the last working version.
			marker := filepath.Join(m.current, fmt.Sprintf("ready-%d", p.Process.Pid))
			if os.Remove(marker) != nil {
				return nil
			}
			if err := m.finish(current); err != nil {
				return fmt.Errorf("Update postponed · TT-105. %w", err)
			}
			return nil
		}
	}
	if time.Since(start) < 20*time.Second {
		if _, ok := installed(m.backup); ok {
			if e := m.rollback(); e != nil {
				return errors.Join(err, e)
			}
			previous, _ := installed(m.current)
			_ = m.save(previous.Version, "Restored prior version", 24*time.Hour)
			return m.run(previous)
		}
	}
	return fmt.Errorf("Toptick closed unexpectedly. Your session files remain on this PC.\n%w", err)
}
func launch() error {
	path, err := os.Executable()
	if err != nil {
		return err
	}
	m := portable(filepath.Dir(path))
	if err = os.MkdirAll(m.root, 0700); err != nil {
		return err
	}
	if st, e := os.Lstat(m.root); e != nil || !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
		return invalid
	}
	lock, err := windows.CreateFile(ptr(filepath.Join(m.root, "portable.lock")), windows.GENERIC_WRITE, 0, nil, windows.OPEN_ALWAYS, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if errors.Is(err, windows.ERROR_SHARING_VIOLATION) {
		return errors.New("Toptick Portable is already open or finishing an update.")
	}
	if err != nil {
		return fmt.Errorf("Keep the launcher in a writable folder.\n%w", err)
	}
	defer windows.CloseHandle(lock)
	m.readSettings()
	shift, _, _ := user32.NewProc("GetAsyncKeyState").Call(0x10)
	if shift&0x8000 != 0 {
		status := "On"
		if m.prefs.Disabled {
			status = "Off"
		}
		choice := message("Automatic app updates: "+status+"\n"+m.prefs.Status+"\n\nYes — enable updates and check now\nNo — disable updates\nCancel — keep current settings", 0x23)
		if choice == 6 || choice == 7 {
			m.prefs.Disabled = choice == 7
			if err = m.save(m.prefs.Version, "Settings saved", 0); err != nil {
				return err
			}
		}
	}
	r, ok := installed(m.current)
	if !ok {
		r, err = m.firstStart()
		if err != nil {
			return err
		}
	}
	return m.run(r)
}

//go:embed NOTICES.txt
var notices string

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--licenses" {
		message(notices, 0)
		return
	}
	if err := launch(); err != nil {
		text := err.Error()
		if !strings.Contains(text, "TT-") {
			text = fmt.Sprintf("TT-%d · %s", issue(err), text)
		}
		message(text+"\n\nUse a writable folder with 5 GB free. Reopen Toptick Portable to retry.", 0x10)
		os.Exit(1)
	}
}
