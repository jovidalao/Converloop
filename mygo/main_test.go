package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWriteBackup(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "对话.json")
	for _, body := range []string{`{"turns":[]}`, `{"turns":["你好"]}`} {
		if err := writeBackup(file, body); err != nil {
			t.Fatal(err)
		}
		data, err := os.ReadFile(file)
		if err != nil || string(data) != body {
			t.Fatalf("read backup: %v %s", err, data)
		}
	}
	if err := writeBackup(dir, "{}"); err == nil {
		t.Fatal("overwrote directory")
	}
	files, err := os.ReadDir(dir)
	if err != nil || len(files) != 1 {
		t.Fatalf("temporary file left behind: %v %v", err, files)
	}
}
func TestExternalLinks(t *testing.T) {
	for _, args := range []string{`{"url":"file:///tmp/document"}`, `{"url":"javascript:void(0)"}`, `{"url":"https:///nohost"}`} {
		if _, err := (&Desktop{}).chrome("open_external", args); err == nil {
			t.Error(args)
		}
	}
}

func TestTrustedOrigin(t *testing.T) {
	const dev = "http://localhost:1420"
	if !trustedOrigin("mygo://localhost") || trustedOrigin("") || trustedOrigin("https://example.com") || trustedOrigin(dev) {
		t.Fatal("shipped builds must trust only the embedded frontend")
	}
	devOrigin = dev
	defer func() { devOrigin = "" }()
	if !trustedOrigin(dev) || trustedOrigin("http://localhost:1421") {
		t.Fatal("dev builds must trust only their own server")
	}
}
