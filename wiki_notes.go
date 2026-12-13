package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// ReplaceWikiNote compares the exact note read by the Markdown parser while
// holding the same lock as normal editor saves. Never create a missing note.
func (a *App) ReplaceWikiNote(scope, base, path, before, after string) error {
	a.fileWriteMu.Lock()
	defer a.fileWriteMu.Unlock()
	if base == "" || !((scope == "workspace" && base == a.GetWorkspacePath()) || (scope == "files" && base == a.GetDirectoryBase())) {
		return fmt.Errorf("wiki note root changed")
	}
	ext := strings.ToLower(filepath.Ext(path))
	if ext != ".md" && ext != ".markdown" {
		return fmt.Errorf("expected a Markdown file")
	}
	target, err := resolvePathInsideBase(base, path, false)
	if err != nil {
		return err
	}
	info, err := os.Lstat(target)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("expected a regular file")
	}
	data, err := os.ReadFile(target)
	if err != nil {
		return err
	}
	if string(data) != before || liveEncryptedNote.Match(data) {
		return fmt.Errorf("wiki note changed or encrypted")
	}
	if before == after {
		return nil
	}
	if err := a.recordFileVersion(scope+"://"+path, target); err != nil {
		return err
	}
	return writeUserFileAtomic(target, []byte(after))
}
