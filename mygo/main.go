package main

import (
	"bufio"
	"context"
	"embed"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
)

//go:embed all:dist
var frontend embed.FS

//go:embed preload.js
var preload string

type message struct {
	ID      uint64          `json:"id"`
	Result  json.RawMessage `json:"result,omitempty"`
	Channel string          `json:"channel,omitempty"`
	Payload json.RawMessage `json:"payload,omitempty"`
	Reveal  string          `json:"reveal,omitempty"`
}

// Set through -ldflags by `pnpm dev` only; empty in every shipped build.
var devOrigin string

// trustedOrigin reports whether origin serves the app's own frontend.
func trustedOrigin(origin string) bool {
	return origin == "mygo://localhost" || origin == "http://mygo.localhost" || devOrigin != "" && origin == devOrigin
}

var stream = mygo.NewEvent[message]("converloop-stream")

type Desktop struct {
	window           *mygo.Window
	mainFrame        *mygo.Rectangle
	restoreMaximized bool
	input            io.WriteCloser
	write            sync.Mutex
	seq              atomic.Uint64
	pending          sync.Map
	done             chan struct{}
}

func (d *Desktop) start() (func(), error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	dir := filepath.Dir(exe)
	node := "node"
	if runtime.GOOS == "darwin" {
		dir = filepath.Join(dir, "../Resources")
	}
	if runtime.GOOS == "windows" {
		node += ".exe"
	}
	data, err := mygo.App.Path(mygo.PathAppData)
	if err != nil {
		return nil, err
	}
	downloads, err := mygo.App.Path(mygo.PathDownloads)
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(filepath.Join(dir, node), filepath.Join(dir, "worker.cjs"), data, downloads)
	cmd.Dir = dir
	cmd.Stderr = os.Stderr
	if d.input, err = cmd.StdinPipe(); err != nil {
		return nil, err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	d.done = make(chan struct{})
	go func() {
		defer close(d.done)
		scanner := bufio.NewScanner(output)
		scanner.Buffer(make([]byte, 65536), 256<<20)
		for scanner.Scan() {
			var m message
			if json.Unmarshal(scanner.Bytes(), &m) != nil {
				continue
			}
			switch {
			case m.Channel != "":
				stream.Broadcast(m)
			case m.Reveal != "":
				mygo.Shell.ShowItemInFolder(m.Reveal)
			default:
				if receiver, ok := d.pending.Load(m.ID); ok {
					receiver.(chan string) <- string(m.Result)
				}
			}
		}
		if scanner.Err() != nil {
			_ = cmd.Process.Kill()
		}
		_ = cmd.Wait()
	}()
	return func() {
		d.input.Close()
		select {
		case <-d.done:
		case <-time.After(2 * time.Second):
			_ = cmd.Process.Kill()
		}
	}, nil
}

// Pass the worker response through without decoding its payload.
func (d *Desktop) Invoke(ctx context.Context, command, args string) (string, error) {
	if strings.HasPrefix(command, "window_") || command == "open_external" || command == "save_backup_as" {
		v, err := d.chrome(command, args)
		if err != nil {
			return "", err
		}
		raw, err := json.Marshal(map[string]any{"ok": true, "value": v})
		return string(raw), err
	}
	if command == "sync_begin" {
		paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Parent: d.window, Directory: true, CreateDirectories: true})
		if err != nil {
			return "", err
		}
		if len(paths) != 1 {
			return `{"ok":true,"value":null}`, nil
		}
		b, _ := json.Marshal(map[string]string{"directory": paths[0]})
		args = string(b)
	}
	id := d.seq.Add(1)
	ch := make(chan string, 1)
	d.pending.Store(id, ch)
	defer d.pending.Delete(id)
	d.write.Lock()
	err := json.NewEncoder(d.input).Encode(map[string]any{"id": id, "command": command, "args": json.RawMessage(args)})
	d.write.Unlock()
	if err != nil {
		return "", err
	}
	select {
	case r := <-ch:
		return r, nil
	case <-d.done:
		return "", errors.New("local_service_unavailable")
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func (d *Desktop) chrome(command, args string) (any, error) {
	w := d.window
	var a struct {
		Size             struct{ Width, Height int }
		Position         struct{ X, Y int }
		Theme            mygo.ThemeSource
		Compact, Animate bool
		URL              string
	}
	if err := json.Unmarshal([]byte(args), &a); err != nil {
		return nil, err
	}
	switch command {
	case "window_set_compact":
		return d.setCompact(a.Compact, a.Animate), nil
	case "window_minimize":
		w.Minimize()
	case "window_close":
		w.Close()
	case "window_is_maximized":
		return w.IsMaximized(), nil
	case "window_toggle_maximize":
		if w.IsMaximized() {
			w.Unmaximize()
		} else {
			w.Maximize()
		}
	case "window_inner_size", "window_outer_size":
		width, height := w.Size()
		return map[string]int{"width": width, "height": height}, nil
	case "window_outer_position":
		x, y := w.Position()
		return map[string]int{"x": x, "y": y}, nil
	case "window_set_position":
		w.SetPosition(a.Position.X, a.Position.Y)
	case "window_set_size":
		w.SetSize(a.Size.Width, a.Size.Height)
	case "window_set_min_size":
		w.SetMinimumSize(a.Size.Width, a.Size.Height)
	case "window_set_theme":
		mygo.Theme.SetSource(a.Theme)
	case "save_backup_as":
		var backup struct{ Content string }
		if err := json.Unmarshal([]byte(args), &backup); err != nil {
			return nil, err
		}
		if !json.Valid([]byte(backup.Content)) {
			return nil, errors.New("invalid_backup")
		}
		path, err := mygo.Dialog.Save(mygo.SaveDialogOptions{Parent: w, DefaultPath: "converloop-" + time.Now().Format("20060102-150405") + ".json", Filters: []mygo.FileFilter{{Name: "JSON", Extensions: []string{"json"}}}, CreateDirectories: true})
		if err != nil || path == "" {
			return "", err
		}
		if !strings.EqualFold(filepath.Ext(path), ".json") {
			return nil, errors.New("expected_json_extension")
		}
		return path, writeBackup(path, backup.Content)
	case "open_external":
		u, err := url.Parse(a.URL)
		if err != nil || u.Hostname() == "" || (u.Scheme != "https" && u.Scheme != "http") {
			return nil, errors.New("url_not_allowed")
		}
		return nil, mygo.Shell.OpenExternal(u.String())
	default:
		return nil, errors.New("invalid_window_command")
	}
	return nil, nil
}

// Complete and sync the new snapshot before replacing the selected file.
func writeBackup(path, content string) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".converloop-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.WriteString(content); err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), path)
}

func main() {
	mygo.App.SetName("Converloop")
	if !mygo.App.RequestSingleInstanceLock() {
		return
	}
	web, err := fs.Sub(frontend, "dist")
	if err != nil {
		log.Fatal(err)
	}
	mygo.SetFrontend(web)
	desktop := &Desktop{}
	stop, err := desktop.start()
	if err != nil {
		log.Fatal(err)
	}
	defer stop()
	mygo.Bind(desktop)
	mygo.App.WhenReady(func() {
		w := mygo.NewWindow(mygo.WindowOptions{Title: "Converloop", URL: "/", Width: 1180, Height: 800, MinWidth: 720, MinHeight: 520, TitleBarStyle: mygo.TitleBarHiddenInset, Frameless: runtime.GOOS == "windows", Page: mygo.PageOptions{PreloadScript: preload}})
		desktop.window = w
		if runtime.GOOS != "darwin" {
			data, err := fs.ReadFile(web, "icon.png")
			if err == nil {
				err = w.SetIcon(data)
			}
			if err != nil {
				log.Printf("window icon: %v", err)
			}
		}
		w.Page().OnWillNavigate(func(e *mygo.NavigateEvent) {
			u, err := url.Parse(e.URL)
			if err != nil || u.User != nil || !trustedOrigin(u.Scheme+"://"+u.Host) {
				e.PreventDefault()
			}
		})
		w.Page().SetWindowOpenHandler(func(mygo.WindowOpenRequest) *mygo.WindowOptions { return nil })
		w.Page().SetPermissionHandler(func(r mygo.PermissionRequest) bool {
			return trustedOrigin(r.Origin) && len(r.Permissions) == 1 && r.Permissions[0] == mygo.PermissionMicrophone
		})
		w.OnClosed(func() { mygo.App.Quit() })
	})
	if err := mygo.App.Run(); err != nil {
		log.Print(err)
	}
}
