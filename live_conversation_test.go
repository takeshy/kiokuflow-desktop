package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestLiveWorkspaceToolsAreReadOnlyAndScoped(t *testing.T) {
	workspace := canonicalTestPath(t, t.TempDir())
	outside := filepath.Join(t.TempDir(), "outside.md")
	for path, content := range map[string]string{
		filepath.Join(workspace, "note.md"): "visible content",
		outside:                             "outside secret",
	} {
		if err := os.WriteFile(path, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	app := NewApp()
	app.workspaceState = testWorkspaceState(t, workspace)
	result, err := app.ReadLiveWorkspaceTool(workspace, "read_file", `{"path":"note.md"}`)
	if err != nil || result.(*LocalFileResult).Content != "visible content" {
		t.Fatalf("unexpected read result: %v, %v", result, err)
	}
	for _, test := range []struct {
		workspace string
		tool      string
		args      string
	}{
		{workspace, "create_note", `{"name":"injected","content":"unexpected"}`},
		{workspace, "read_file", `{"path":"files://outside.md"}`},
		{filepath.Dir(outside), "list_files", "{}"},
	} {
		if _, err := app.ReadLiveWorkspaceTool(test.workspace, test.tool, test.args); err == nil {
			t.Fatalf("allowed an invalid Live tool call: %#v", test)
		}
	}
	if runtime.GOOS == "windows" {
		return
	}
	if err := os.Symlink(outside, filepath.Join(workspace, "linked.md")); err != nil {
		t.Fatal(err)
	}
	result, err = app.ReadLiveWorkspaceTool(workspace, "search_files", `{"query":"outside secret"}`)
	if err != nil || len(result.([]FileSearchResult)) != 0 {
		t.Fatalf("search followed a symlink outside Workspace: %v, %v", result, err)
	}
}

func TestLiveWriteCreatesOrAppendsVisibleMarkdownInSameWorkspace(t *testing.T) {
	workspace := canonicalTestPath(t, t.TempDir())
	app := NewApp()
	app.workspaceState = testWorkspaceState(t, workspace)
	path, err := app.WriteLiveNote(workspace, "create_note", "notes/one", "first", nil)
	if err != nil || path != "notes/one.md" {
		t.Fatalf("create: %s %v", path, err)
	}
	dirty := "unsaved"
	for _, args := range []struct {
		base, op, path string
		editor         *string
	}{
		{workspace, "create_note", path, nil}, {workspace, "append_to_note", path, &dirty},
		{workspace, "append_to_note", "missing.md", nil}, {workspace, "create_note", "../outside.md", nil},
		{workspace, "create_note", ".llm-hub/state/note.md", nil}, {workspace, "create_note", "notes/config.js", nil},
		{workspace, "create_note", "nested/node_modules/pkg/note.md", nil},
		{workspace, "append_to_note", "node_modules/note.md", nil},
		{"wrong workspace", "append_to_note", path, nil},
	} {
		if _, err := app.WriteLiveNote(args.base, args.op, args.path, "bad", args.editor); err == nil {
			t.Fatalf("unexpected write: %#v", args)
		}
	}
	if _, err = app.WriteLiveNote(workspace, "append_to_note", path, "second", nil); err != nil {
		t.Fatal(err)
	}
	content, err := os.ReadFile(filepath.Join(workspace, path))
	if err != nil || string(content) != "first\nsecond" {
		t.Fatalf("content=%q err=%v", content, err)
	}
}

func TestLiveEditRequiresUnchangedReviewedNote(t *testing.T) {
	workspace := canonicalTestPath(t, t.TempDir())
	app := NewApp()
	app.workspaceState = testWorkspaceState(t, workspace)
	before, stale := "first\nsecond", "old"
	path, err := app.WriteLiveNote(workspace, "create_note", "item.md", before, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, expected := range []*string{nil, &stale} {
		if _, err := app.WriteLiveNote(workspace, "edit_note", path, "unexpected", expected); err == nil {
			t.Fatal("accepted an edit without a matching reviewed version")
		}
	}
	if _, err := app.WriteLiveNote(workspace, "edit_note", path, "first\nupdated", &before); err != nil {
		t.Fatal(err)
	}
	if content, err := os.ReadFile(filepath.Join(workspace, path)); err != nil || string(content) != "first\nupdated" {
		t.Fatalf("edit: %q %v", content, err)
	}
}
