package main

import (
	"crypto/md5"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

const maxWorkspaceChunk = 4 << 20

func (a *App) ReadWorkspaceChunk(path string, offset int64, length int, expectedSize int64) (string, error) {
	if offset < 0 || length <= 0 || length > maxWorkspaceChunk {
		return "", fmt.Errorf("invalid chunk range")
	}
	target, err := a.workspacePath(path, false)
	if err != nil {
		return "", err
	}
	f, err := os.Open(target)
	if err != nil {
		return "", err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() != expectedSize {
		return "", fmt.Errorf("workspace file size changed during transfer")
	}
	buf := make([]byte, length)
	if _, err = f.ReadAt(buf, offset); err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(buf), nil
}

// Staging stays outside the sync inventory. The bridge can only refer to
// open transfers by ticket, never choose a temporary file to replace.
type workspaceWrite struct {
	file                   *os.File
	path, target, previous string
	size                   int64
}

func (a *App) BeginWorkspaceWrite(path, previous string) (string, error) {
	a.fileWriteMu.Lock()
	defer a.fileWriteMu.Unlock()
	target, err := a.workspacePath(path, true)
	if err != nil {
		return "", err
	}
	dir, err := a.workspacePath(".llm-hub/transfers", true)
	if err != nil {
		return "", err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	f, err := os.CreateTemp(dir, "transfer-*")
	if err != nil {
		return "", err
	}
	if a.workspaceWrites == nil {
		a.workspaceWrites = make(map[string]*workspaceWrite)
	}
	id := filepath.Base(f.Name())
	a.workspaceWrites[id] = &workspaceWrite{file: f, path: path, target: target, previous: previous}
	return id, nil
}

func (a *App) AppendWorkspaceChunk(id string, offset int64, encoded string) error {
	a.fileWriteMu.Lock()
	defer a.fileWriteMu.Unlock()
	w := a.workspaceWrites[id]
	if w == nil || offset != w.size || len(encoded) > base64.StdEncoding.EncodedLen(maxWorkspaceChunk) {
		return fmt.Errorf("invalid workspace transfer or offset")
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) == 0 || len(data) > maxWorkspaceChunk {
		return fmt.Errorf("invalid workspace chunk")
	}
	n, err := w.file.Write(data)
	w.size += int64(n)
	return err
}

// A negative length aborts the transfer, including after a failed checksum.
func (a *App) EndWorkspaceWrite(id string, length int64) error {
	a.fileWriteMu.Lock()
	defer a.fileWriteMu.Unlock()
	w := a.workspaceWrites[id]
	if w == nil {
		return fmt.Errorf("unknown workspace transfer")
	}
	delete(a.workspaceWrites, id)
	defer os.Remove(w.file.Name())
	if err := w.file.Close(); err != nil {
		return err
	}
	if length < 0 {
		return nil
	}
	if length != w.size {
		return fmt.Errorf("incomplete workspace transfer")
	}
	target, err := a.workspacePath(w.path, true)
	if err != nil || target != w.target {
		return fmt.Errorf("workspace changed during transfer")
	}
	if err = verifyWorkspaceTarget(target, w.previous); err != nil {
		return err
	}
	if err = a.recordFileVersion(w.path, target); err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(target), 0755); err != nil {
		return err
	}
	if err = os.Rename(w.file.Name(), target); err != nil {
		return err
	}
	fileChecksumCache.Delete(target)
	return nil
}

func verifyWorkspaceTarget(path, previous string) error {
	f, err := os.Open(path)
	if os.IsNotExist(err) && previous == "" {
		return nil
	}
	if err != nil {
		return err
	}
	defer f.Close()
	hash := md5.New()
	if _, err = io.Copy(hash, f); err != nil {
		return err
	}
	if hex.EncodeToString(hash.Sum(nil)) != previous {
		return fmt.Errorf("local file changed during transfer")
	}
	return nil
}
