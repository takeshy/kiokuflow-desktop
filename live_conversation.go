package main

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// ReadLiveWorkspaceTool exposes only the read operations used by Live voice chat.
func (a *App) ReadLiveWorkspaceTool(workspace, name, arguments string) (any, error) {
	switch name {
	case "read_file", "list_files", "search_files":
	default:
		return nil, fmt.Errorf("unsupported Live Workspace tool %q", name)
	}
	if workspace == "" || a.GetWorkspacePath() != workspace {
		return nil, fmt.Errorf("the active Workspace has changed")
	}
	result, _, err := a.executeFileTool(name, arguments, pdfExtractText)
	if a.GetWorkspacePath() != workspace {
		return nil, fmt.Errorf("the active Workspace has changed")
	}
	return result, err
}

// WriteLiveNote handles the two non-destructive operations offered in a Live call.
// Bind the destination to the Workspace in which the user started the call.
func (a *App) WriteLiveNote(workspace, operation, path, content string, editorContent *string) (string, error) {
	a.fileWriteMu.Lock()
	defer a.fileWriteMu.Unlock()
	if workspace == "" || a.GetWorkspacePath() != workspace {
		return "", fmt.Errorf("the active Workspace has changed")
	}
	if operation != "create_note" && operation != "append_to_note" {
		return "", fmt.Errorf("unknown Live note operation")
	}
	path, err := aiWorkspacePath(path)
	if err != nil {
		return "", err
	}
	if filepath.Ext(path) == "" {
		path += ".md"
	}
	if !strings.EqualFold(filepath.Ext(path), ".md") || strings.TrimSpace(content) == "" || len(content) > 128000 {
		return "", fmt.Errorf("Live requires a Markdown path and nonempty note content (up to 128 KB)")
	}
	current := workspace
	for _, component := range strings.Split(path, "/") {
		if excludedInventoryDirectory(strings.ToLower(component)) || strings.HasPrefix(component, ".") || strings.Contains(component, ":") {
			return "", fmt.Errorf("Live requires a relative, visible note path")
		}
		current = filepath.Join(current, component)
		info, err := os.Lstat(current)
		if err != nil && !os.IsNotExist(err) {
			return "", err
		}
		if err == nil && (info.Mode()&os.ModeSymlink != 0 || (!info.IsDir() && !info.Mode().IsRegular())) {
			return "", fmt.Errorf("unsupported Live note path")
		}
	}
	target, err := resolvePathInsideBase(workspace, path, operation == "create_note")
	if err != nil {
		return "", err
	}
	if operation == "create_note" {
		if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			return "", err
		}
		f, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
		if err != nil {
			return "", err
		}
		_, err = f.WriteString(content)
		closeErr := f.Close()
		if err == nil {
			err = closeErr
		}
		if err != nil {
			os.Remove(target)
			return "", err
		}
		return path, nil
	}
	existing, err := os.ReadFile(target)
	if err != nil {
		return "", err
	}
	if liveEncryptedNote.Match(existing) {
		return "", fmt.Errorf("Live cannot append to an encrypted note")
	}
	if editorContent != nil && *editorContent != string(existing) {
		return "", fmt.Errorf("save the open note before appending from Live")
	}
	if err := a.recordFileVersion(path, target); err != nil {
		return "", err
	}
	return path, writeUserFileAtomic(target, []byte(joinFileContent(string(existing), content)))
}

var liveEncryptedNote = regexp.MustCompile(`^---\r?\nencrypted:\s*true`)
