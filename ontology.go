package main

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

type OntologyCandidate struct {
	Path        string `json:"path"`
	Frontmatter string `json:"frontmatter,omitempty"`
}

func privateOntologyPath(path, secretFolder string) bool {
	name := strings.ToLower(path)
	for _, part := range strings.Split(name, "/") {
		if part == "" || strings.HasPrefix(part, ".") || strings.HasSuffix(part, ".") ||
			strings.TrimSpace(part) != part || excludedInventoryDirectory(part) || strings.ContainsAny(part, "\\:*?\"<>|") {
			return true
		}
	}
	for _, dir := range []string{"secrets", strings.Trim(strings.ToLower(filepath.ToSlash(secretFolder)), "/")} {
		if dir != "" && (name == dir || strings.HasPrefix(name, dir+"/")) {
			return true
		}
	}
	switch name {
	case "settings.json", "encrypted-auth.json", "_encrypted-auth.json", "_sync-meta.json":
		return true
	}
	return false
}

func ontologyExtension(path string) bool {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".md", ".jsonld", ".json":
		return true
	}
	return false
}

// Only the metadata is needed by the picker. Never send every note body over
// the WebView bridge or scan arbitrary media looking for frontmatter.
func ontologyFrontmatter(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	scan := bufio.NewScanner(io.LimitReader(f, 64*1024))
	if !scan.Scan() || strings.TrimPrefix(scan.Text(), "\uFEFF") != "---" {
		return ""
	}
	var header strings.Builder
	header.WriteString("---\n")
	for scan.Scan() {
		header.WriteString(scan.Text())
		header.WriteByte('\n')
		if scan.Text() == "---" {
			return header.String()
		}
	}
	return ""
}

func (a *App) ListOntologyCandidates(workspace, secretFolder string) ([]OntologyCandidate, error) {
	if workspace == "" || a.GetWorkspacePath() != workspace {
		return nil, fmt.Errorf("the active Workspace has changed")
	}
	files := []OntologyCandidate{}
	err := filepath.WalkDir(workspace, func(current string, entry os.DirEntry, err error) error {
		if current == workspace {
			return err
		}
		if err != nil {
			// An inaccessible subdirectory should not hide other candidates.
			return nil
		}
		rel, err := filepath.Rel(workspace, current)
		if err != nil {
			return err
		}
		path := filepath.ToSlash(rel)
		if privateOntologyPath(path, secretFolder) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !entry.Type().IsRegular() || !ontologyExtension(path) {
			return nil
		}
		candidate := OntologyCandidate{Path: path}
		if strings.EqualFold(filepath.Ext(path), ".md") {
			candidate.Frontmatter = ontologyFrontmatter(current)
			if liveEncryptedNote.MatchString(candidate.Frontmatter) {
				return nil
			}
		}
		files = append(files, candidate)
		return nil
	})
	return files, err
}

// Resolve against the Workspace captured by the caller, even if the user
// switches workspaces while the operation is in flight. Reject link aliases
// that would bypass the picker's path exclusions.
func (a *App) ontologyTarget(workspace, secretFolder, path string, create bool) (string, error) {
	if workspace == "" || a.GetWorkspacePath() != workspace {
		return "", fmt.Errorf("the active Workspace has changed")
	}
	if privateOntologyPath(path, secretFolder) || !ontologyExtension(path) || (create && !strings.EqualFold(filepath.Ext(path), ".md")) {
		return "", fmt.Errorf("invalid ontology path")
	}
	current := workspace
	for _, part := range strings.Split(path, "/") {
		current = filepath.Join(current, part)
		info, err := os.Lstat(current)
		if err != nil {
			if create && os.IsNotExist(err) {
				break
			}
			return "", err
		}
		if !info.IsDir() && !info.Mode().IsRegular() {
			return "", fmt.Errorf("unsupported ontology path")
		}
	}
	return resolvePathInsideBase(workspace, path, create)
}

func (a *App) ReadOntologyFile(workspace, secretFolder, path string) (string, error) {
	target, err := a.ontologyTarget(workspace, secretFolder, path, false)
	if err != nil {
		return "", err
	}
	data, err := os.ReadFile(target)
	if err != nil {
		return "", err
	}
	if liveEncryptedNote.Match(data) || a.GetWorkspacePath() != workspace {
		return "", fmt.Errorf("ontology unavailable")
	}
	return string(data), nil
}

// A new note is exclusive. A comment edit must still match the snapshot in
// the dialog and gets the same file history as a normal Workspace edit.
func (a *App) SaveOntologyNote(workspace, secretFolder, path, content string, original *string) error {
	a.fileWriteMu.Lock()
	defer a.fileWriteMu.Unlock()
	target, err := a.ontologyTarget(workspace, secretFolder, path, original == nil)
	if err != nil {
		return err
	}
	if original == nil {
		created, err := tryCreateTextFile(target, content)
		if err != nil {
			return err
		}
		if !created {
			return os.ErrExist
		}
		return nil
	}
	matches, err := fileContentMatches(target, []byte(*original))
	if err != nil {
		return err
	}
	if !matches || liveEncryptedNote.MatchString(*original) {
		return fmt.Errorf("the note has changed")
	}
	if err := a.recordFileVersion(path, target); err != nil {
		return err
	}
	return writeUserFileAtomic(target, []byte(content))
}
