package main

import "testing"

func TestReplaceWikiNote(t *testing.T) {
	app, base := testDirectoryApp(t)
	app.workspaceState = testWorkspaceState(t, t.TempDir())
	if err := app.WriteFile("files://note.md", "[[before]]"); err != nil {
		t.Fatal(err)
	}
	if err := app.WriteWorkspaceFile("note.md", "other"); err != nil {
		t.Fatal(err)
	}
	if err := app.ReplaceWikiNote("files", base, "note.md", "[[before]]", "[[after]]"); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ scope, root, path, expected string }{
		{"files", base, "note.md", "[[before]]"},
		{"files", base, "missing.md", ""},
		{"workspace", base, "note.md", "[[after]]"},
		{"workspace", app.GetWorkspacePath(), "../note.md", "other"},
	} {
		if err := app.ReplaceWikiNote(c.scope, c.root, c.path, c.expected, "bad"); err == nil {
			t.Fatalf("unexpected write: %+v", c)
		}
	}
	file, err := app.ReadFile("files://note.md")
	if err != nil || file.Content != "[[after]]" {
		t.Fatalf("Files: %v %v", file, err)
	}
	file, err = app.ReadWorkspaceFile("note.md")
	if err != nil || file.Content != "other" {
		t.Fatalf("Workspace: %v %v", file, err)
	}
	versions, err := app.ListFileHistory("files://note.md")
	if err != nil || len(versions) != 1 {
		t.Fatalf("history: %v %v", versions, err)
	}
	prev, err := app.ReadFileHistoryContent("files://note.md", versions[0].ID)
	if err != nil || prev != "[[before]]" {
		t.Fatalf("previous content: %s %v", prev, err)
	}
}
