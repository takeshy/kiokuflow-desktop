package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOntologyCandidatesAndScopedRead(t *testing.T) {
	app := NewApp()
	base := canonicalTestPath(t, t.TempDir())
	app.workspaceState = testWorkspaceState(t, base)
	const secret = "private/keys"
	header := "---\r\ntype: Ontology\r\ntitle: Test\r\n---\r\n"
	note := header + strings.Repeat("data", 16000)
	for path, content := range map[string]string{
		"rules/test.md": note, "rules/rule.jsonld": "{}", "plain.json": "{}",
		"Secrets/hidden.md": note, "Private/Keys/key.md": note, "settings.json": "{}",
		"node_modules/lib/ontology.md": note, "ignored.txt": note,
		".private/test.md": note, "locked.md": "---\nencrypted: true\n---\nsecret",
	} {
		if err := app.WriteWorkspaceFile(path, content); err != nil {
			t.Fatal(err)
		}
	}
	list, err := app.ListOntologyCandidates(base, secret)
	if err != nil || len(list) != 3 {
		t.Fatalf("candidates: %#v %v", list, err)
	}
	if list[2].Path != "rules/test.md" || list[2].Frontmatter != strings.ReplaceAll(header, "\r\n", "\n") {
		t.Fatalf("unexpected metadata %q", list[2].Frontmatter)
	}
	if content, err := app.ReadOntologyFile(base, secret, "rules/test.md"); err != nil || content != note {
		t.Fatalf("expected full note, got %d bytes: %v", len(content), err)
	}
	for _, path := range []string{"Secrets/hidden.md", "Private/Keys/key.md", "locked.md", ".private/test.md",
		"settings.json", "node_modules/lib/ontology.md", "../test.md", "/rules/test.md", "ignored.txt", "private//keys/key.md"} {
		if _, err := app.ReadOntologyFile(base, secret, path); err == nil {
			t.Errorf("unexpected read of %q", path)
		}
	}
	app.workspaceState = testWorkspaceState(t, t.TempDir())
	if _, err := app.ReadOntologyFile(base, secret, "rules/test.md"); err == nil {
		t.Fatal("read from previous Workspace")
	}
	if err := app.SaveOntologyNote(base, secret, "another.md", note, nil); err == nil {
		t.Fatal("saved to previous Workspace")
	}
}

func TestOntologySaveChecksSnapshotAndKeepsHistory(t *testing.T) {
	app := NewApp()
	base := canonicalTestPath(t, t.TempDir())
	app.workspaceState = testWorkspaceState(t, base)
	path := "Ontologies/one.md"
	first := "first"
	if err := app.SaveOntologyNote(base, "", path, first, nil); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{path, "../outside.md", ".llm-hub/settings.md", "Secrets/x.md", "rules.json", "other/x:bad.md"} {
		if err := app.SaveOntologyNote(base, "", invalid, "duplicate", nil); err == nil {
			t.Errorf("unexpected create of %q", invalid)
		}
	}
	if err := app.SaveOntologyNote(base, "", path, "second", &first); err != nil {
		t.Fatal(err)
	}
	if err := app.SaveOntologyNote(base, "", path, "stale", &first); err == nil {
		t.Fatal("replaced changed file")
	}
	if content, err := os.ReadFile(filepath.Join(base, path)); err != nil || string(content) != "second" {
		t.Fatalf("unexpected saved content: %q %v", content, err)
	}
	history, err := app.ListFileHistory("workspace://" + path)
	if err != nil || len(history) != 1 {
		t.Fatalf("edit history: %#v %v", history, err)
	}
	if previous, err := app.ReadFileHistoryContent("workspace://"+path, history[0].ID); err != nil || previous != first {
		t.Fatalf("previous content: %q %v", previous, err)
	}
}
