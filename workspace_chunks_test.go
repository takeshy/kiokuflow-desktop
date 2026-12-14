package main

import (
	"crypto/md5"
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestWorkspaceChunks(t *testing.T) {
	root := t.TempDir()
	a := NewApp()
	a.workspaceState = testWorkspaceState(t, root)
	path := "nested/blob.bin"
	if _, err := a.BeginWorkspaceWrite("../escape", ""); err == nil {
		t.Fatal("accepted traversal")
	}
	begin := func(previous string) string {
		id, err := a.BeginWorkspaceWrite(path, previous)
		if err != nil {
			t.Fatal(err)
		}
		if a.AppendWorkspaceChunk(id, 1, "AQID") == nil {
			t.Fatal("accepted gap")
		}
		if err := a.AppendWorkspaceChunk(id, 0, "AQID"); err != nil {
			t.Fatal(err)
		}
		if err := a.AppendWorkspaceChunk(id, 3, "/w=="); err != nil {
			t.Fatal(err)
		}
		return id
	}
	id := begin("")
	if files, err := a.ListWorkspaceFiles(); err != nil || len(files) != 0 {
		t.Fatalf("partial file visible %v %v", files, err)
	}
	if err := a.EndWorkspaceWrite(id, 4); err != nil {
		t.Fatal(err)
	}
	if got, err := a.ReadWorkspaceChunk(path, 2, 2, 4); err != nil || got != "A/8=" {
		t.Fatalf("bad read %q %v", got, err)
	}
	if _, err := a.ReadWorkspaceChunk(path, 0, 1, 3); err == nil {
		t.Fatal("accepted a local append")
	}
	if _, err := a.ReadWorkspaceChunk(path, 1, maxWorkspaceChunk+1, 4); err == nil {
		t.Fatal("accepted oversize read")
	}
	if _, err := a.ReadWorkspaceChunk(path, 2, 3, 4); err == nil {
		t.Fatal("accepted truncated read")
	}
	id = begin(fmt.Sprintf("%x", md5.Sum([]byte{1, 2, 3, 255})))
	local := filepath.Join(root, path)
	if err := os.WriteFile(local, []byte("edit"), 0600); err != nil {
		t.Fatal(err)
	}
	if a.EndWorkspaceWrite(id, 4) == nil {
		t.Fatal("overwrote edit")
	}
	if err := a.EndWorkspaceWrite(begin(""), -1); err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(local); err != nil || string(got) != "edit" {
		t.Fatal("lost edit")
	}
	if staged, _ := os.ReadDir(filepath.Join(root, ".llm-hub", "transfers")); len(staged) != 0 {
		t.Fatal("leaked staging file")
	}
	if err := a.EndWorkspaceWrite(begin(fmt.Sprintf("%x", md5.Sum([]byte("edit")))), 4); err != nil {
		t.Fatal(err)
	}
	if got, err := a.ReadWorkspaceChunk(path, 0, 4, 4); err != nil || got != base64.StdEncoding.EncodeToString([]byte{1, 2, 3, 255}) {
		t.Fatal("update failed")
	}
}
