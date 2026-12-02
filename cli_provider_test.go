package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestParseCodexModelsCatalog(t *testing.T) {
	models, err := parseCodexModelsCatalog([]byte(`{"models":[{"slug":"gpt-visible","display_name":"GPT Visible","visibility":"list"},{"slug":"gpt-hidden","visibility":"hide"},{"slug":"gpt-fallback","visibility":"list"}]}`))
	if err != nil {
		t.Fatal(err)
	}
	want := []CLIModelOption{{ID: "gpt-visible", DisplayName: "GPT Visible"}, {ID: "gpt-fallback", DisplayName: "gpt-fallback"}}
	if !reflect.DeepEqual(models, want) {
		t.Fatalf("models = %#v, want %#v", models, want)
	}
}

func TestFormatCLIHistory(t *testing.T) {
	got := formatCLIHistory([]ChatMessage{
		{Role: "user", Content: "Inspect notes"},
		{Role: "assistant", Content: "Ready"},
	}, "Stay concise")
	want := "System: Stay concise\n\nUser: Inspect notes\n\nAssistant: Ready"
	if got != want {
		t.Fatalf("unexpected prompt:\n%s", got)
	}
}

func TestLatestUserMessage(t *testing.T) {
	messages := []ChatMessage{{Role: "user", Content: "first"}, {Role: "assistant", Content: "reply"}, {Role: "user", Content: "latest"}}
	if got := latestUserMessage(messages); got != "latest" {
		t.Fatalf("got %q", got)
	}
}

func TestResolveCLIRejectsUnknownKind(t *testing.T) {
	if _, err := resolveCLI("other", "", nil); err == nil {
		t.Fatal("expected unknown provider error")
	}
}

func TestCodexTurnOutputPrefersFinalAnswerAndDeduplicates(t *testing.T) {
	output := newCodexTurnOutput()
	output.addCompletedItem(json.RawMessage(`{"item":{"id":"reasoning","type":"reasoning","summary":["Inspecting workspace"]}}`))
	output.addCompletedItem(json.RawMessage(`{"item":{"id":"command","type":"commandExecution"}}`))
	output.addCompletedItem(json.RawMessage(`{"item":{"id":"change","type":"fileChange"}}`))
	output.addCompletedItem(json.RawMessage(`{"item":{"id":"commentary","type":"agentMessage","phase":"commentary","text":"Working"}}`))
	final := json.RawMessage(`{"item":{"id":"final","type":"agentMessage","phase":"final_answer","text":"Done"}}`)
	output.addCompletedItem(final)
	output.addCompletedItem(final)
	if got := output.text(); got != "Done" {
		t.Fatalf("got %q", got)
	}
	if len(output.toolsUsed) != 2 || output.toolsUsed[0] != "shell" || output.toolsUsed[1] != "file_change" {
		t.Fatalf("tools=%#v", output.toolsUsed)
	}
	if output.thinkingText() != "Inspecting workspace" {
		t.Fatalf("thinking=%q", output.thinkingText())
	}
}

func TestCodexToolItemsCarryTheCallDetail(t *testing.T) {
	output := newCodexTurnOutput()
	var announced []string
	output.onTool = func(name, detail string) {
		announced = append(announced, name+"|"+detail)
	}
	output.addCompletedItem(json.RawMessage(`{"item":{"id":"1","type":"commandExecution","command":["rg","-n","needle"]}}`))
	output.addCompletedItem(json.RawMessage(`{"item":{"id":"2","type":"commandExecution","command":"ls -la"}}`))
	output.addCompletedItem(json.RawMessage(`{"item":{"id":"3","type":"fileChange","changes":[{"path":"a.md"},{"path":"b.md"}]}}`))
	output.addCompletedItem(json.RawMessage(`{"item":{"id":"4","type":"webSearch","query":"退職金 規程"}}`))
	output.addCompletedItem(json.RawMessage(`{"item":{"id":"5","type":"dynamicToolCall","tool":"read_file","arguments":{"path":"Notes/a.md"}}}`))
	output.addCompletedItem(json.RawMessage(`{"item":{"id":"6","type":"imageView"}}`))

	want := []string{
		"shell|rg -n needle",
		"shell|ls -la",
		"file_change|a.md, b.md",
		"web_search|退職金 規程",
		"read_file|Notes/a.md",
		"image_view|",
	}
	if len(announced) != len(want) {
		t.Fatalf("announced=%#v", announced)
	}
	for index, value := range want {
		if announced[index] != value {
			t.Fatalf("announced[%d]=%q, want %q", index, announced[index], value)
		}
	}
	// Repeated calls stay a single chip while each one is still announced.
	if len(output.toolsUsed) != 5 || output.toolsUsed[0] != "shell" {
		t.Fatalf("toolsUsed=%#v", output.toolsUsed)
	}
}

func TestCodexApprovalRequestsAreDeclinedWithoutUI(t *testing.T) {
	var buffer bytes.Buffer
	message := codexRPCMessage{ID: json.RawMessage(`42`), Method: "item/fileChange/requestApproval"}
	if err := respondToCodexServerRequest(json.NewEncoder(&buffer), message); err != nil {
		t.Fatal(err)
	}
	var response map[string]any
	if err := json.Unmarshal(buffer.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	result := response["result"].(map[string]any)
	if result["decision"] != "decline" {
		t.Fatalf("unexpected response: %#v", response)
	}
}

func TestCodexDynamicToolsExposeWorkspaceAndCustomTools(t *testing.T) {
	request := ChatRequest{
		EnableFileTools: true,
		FileToolMode:    "all",
		CustomTools: []ChatToolDefinition{{
			Name: "run_skill_workflow", Description: "Run a skill workflow",
			Parameters: map[string]any{"type": "object", "properties": map[string]any{}},
		}},
	}
	tools := codexDynamicTools(request)
	found := map[string]bool{}
	for _, tool := range tools {
		if name, ok := tool["name"].(string); ok {
			found[name] = true
		}
	}
	for _, name := range []string{"read_file", "propose_file_edit", "run_skill_workflow"} {
		if !found[name] {
			t.Fatalf("dynamic tool %q was not exposed", name)
		}
	}
}

func TestCodexInitializeOptsIntoExperimentalAPI(t *testing.T) {
	params := codexInitializeParams()
	capabilities, ok := params["capabilities"].(map[string]any)
	if !ok || capabilities["experimentalApi"] != true {
		t.Fatalf("initialize capabilities = %#v", params["capabilities"])
	}
}

func TestCodexReasoningEffortDefaultsAndValidates(t *testing.T) {
	for _, effort := range []string{"minimal", "low", "medium", "high", "xhigh"} {
		if got := codexReasoningEffort(effort); got != effort {
			t.Fatalf("effort %q became %q", effort, got)
		}
	}
	if got := codexReasoningEffort("invalid"); got != "low" {
		t.Fatalf("invalid effort became %q", got)
	}
}

// Notices printed between frames are skipped.
func TestClaudePrintReadsResultAndThinking(t *testing.T) {
	input := bytes.NewBufferString(`{"type":"system","subtype":"init"}
A new version of Claude Code is available.
{"type":"stream_event","event":{"delta":{"type":"thinking_delta","thinking":"a thought"}}}
{"type":"stream_event","event":{"delta":{"type":"text_delta","text":"OK"}}}
{"type":"result","result":"OK","is_error":false}
`)
	result, err := NewApp().readClaudePrint(ChatRequest{}, input)
	if err != nil || result.Thinking != "a thought" || result.Content != "OK" {
		t.Fatalf("result=%#v err=%v", result, err)
	}
}

func TestClaudePrintChatUsesStdinForAttachmentsAndPrivateSystemFile(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("test CLI uses a POSIX shell")
	}
	workspace := canonicalTestPath(t, t.TempDir())
	binary := filepath.Join(workspace, "mock-claude")
	const script = `#!/bin/sh
set -eu
printf '%s\n' "$@" > args
while [ "$#" -gt 0 ]; do
  if [ "$1" = --system-prompt-file ]; then
    cat "$2" > system-copy
    printf '%s' "$2" > system-path
    break
  fi
  shift
done
cat > turn.json
printf '%s\n' '{"type":"result","result":"reply"}'
`
	if err := os.WriteFile(binary, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	app := NewApp()
	app.workspaceState = testWorkspaceState(t, workspace)
	result, err := app.Chat(ChatRequest{Provider: "cli", CLIType: "claude", CLIPath: binary, SystemPrompt: "system instructions",
		Messages: []ChatMessage{{Role: "user", Content: "inspect", Attachments: []ChatAttachment{{Name: "note.pdf", MimeType: "application/pdf", Data: "YQ=="}}}}})
	if err != nil || result.Content != "reply" {
		t.Fatalf("result=%#v err=%v", result, err)
	}
	read := func(name string) string {
		t.Helper()
		data, err := os.ReadFile(filepath.Join(workspace, name))
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	if args := read("args"); !strings.Contains(args, "--settings\n"+`{"permissions":{"allow":["Read(./**)"],"blockReadsOutsideWorkingDirectories":true}}`) || !strings.Contains(args, "--tools\n\n") || !strings.Contains(args, "--no-session-persistence") || !strings.Contains(args, "--permission-mode\ndontAsk") || strings.Contains(args, "system instructions") {
		t.Fatal("unexpected Claude print arguments")
	}
	if read("system-copy") != "system instructions" || !strings.Contains(read("turn.json"), `"media_type":"application/pdf"`) {
		t.Fatal("lost system prompt or attachment")
	}
	if _, err := os.Stat(read("system-path")); !os.IsNotExist(err) {
		t.Fatal("temporary prompt was retained")
	}
}

func TestClaudePrintReconcilesSnapshotsAroundToolUse(t *testing.T) {
	const frames = `{"type":"stream_event","event":{"type":"message_start","message":{"id":"a"}}}
{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"text"}}}
{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"I'll "}}}
{"type":"stream_event","event":{"type":"content_block_start","index":1,"content_block":{"type":"tool_use"}}}
{"type":"assistant","message":{"id":"a","content":[{"type":"text","text":"I'll search."},{"type":"tool_use"}]}}
{"type":"user","message":{"content":"tool result"}}
{"type":"stream_event","event":{"type":"message_start","message":{"id":"b"}}}
{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"The"}}}
{"type":"stream_event","event":{"type":"message_start","message":{"id":"c"}}}
{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"text"}}}
{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"There"}}}
{"type":"assistant","message":{"id":"c","content":[{"type":"text","text":"There"},{"type":"text","text":" are three."}]}}
`
	for _, final := range []string{"", "There are three.", " are three."} {
		result, err := NewApp().readClaudePrint(ChatRequest{}, strings.NewReader(frames+`{"type":"result","result":"`+final+`"}`))
		if err != nil || result.Content != "I'll search.\n\nThe\n\nThere are three." {
			t.Fatalf("final=%q result=%#v err=%v", final, result, err)
		}
	}
}

func TestClaudePrintHistoricalAttachmentBudget(t *testing.T) {
	note := "日本語"
	input := []ChatMessage{
		{Role: "user", Content: "old", Attachments: []ChatAttachment{{Name: "old.pdf", MimeType: "application/pdf", Data: "QUJD"}}},
		{Role: "user", Content: "recent", Attachments: []ChatAttachment{
			{Name: "note.md", MimeType: "text/plain", Text: &note},
			{Name: "recent.pdf", MimeType: "application/pdf", Data: "UEZG"},
			{Name: "voice", MimeType: "audio/wav", Data: "AAAA"},
		}},
		{Role: "user", Content: "now", Attachments: []ChatAttachment{
			{Name: "now.png", MimeType: "image/png", Data: "aW1hZ2U="},
			{Name: "now.txt", MimeType: "text/plain", Data: "44GC"},
		}},
	}
	blocks := claudePrintContent(input, 16)
	var labels []string
	for _, block := range blocks {
		if block["type"] == "text" {
			labels = append(labels, block["text"].(string))
		} else {
			labels = append(labels, block["source"].(map[string]any)["data"].(string))
		}
	}
	want := []string{"user: old", "Earlier attachment omitted (size limit): old.pdf (application/pdf)",
		"user: recent", "--- BEGIN FILE: note.md ---\n日本語\n--- END FILE: note.md ---", "recent.pdf", "UEZG",
		"Attachment unavailable: voice (audio/wav)", "user: now", "now.png", "aW1hZ2U=",
		"--- BEGIN FILE: now.txt ---\nあ\n--- END FILE: now.txt ---"}
	if !reflect.DeepEqual(labels, want) {
		t.Fatalf("blocks = %#v", labels)
	}
	if got := claudePrintContent(input, 15)[4]["text"]; got != "Earlier attachment omitted (size limit): note.md (text/plain)" {
		t.Fatalf("UTF-8 base64 budget: %q", got)
	}
}

func TestClaudePrintStopRemovesPrompt(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("test CLI uses a POSIX shell")
	}
	workspace := canonicalTestPath(t, t.TempDir())
	binary := filepath.Join(workspace, "mock-claude")
	const script = `#!/bin/sh
while [ "$#" -gt 0 ]; do
  if [ "$1" = --system-prompt-file ]; then
    printf '%s' "$2" > system-path
    break
  fi
  shift
done
exec sleep 30
`
	if err := os.WriteFile(binary, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	app := NewApp()
	app.workspaceState = testWorkspaceState(t, workspace)
	done := make(chan error, 1)
	go func() {
		_, err := app.Chat(ChatRequest{Provider: "cli", CLIType: "claude", CLIPath: binary, SystemPrompt: "private"})
		done <- err
	}()
	defer app.StopCLI()
	deadline := time.Now().Add(5 * time.Second)
	var path string
	for time.Now().Before(deadline) {
		data, _ := os.ReadFile(filepath.Join(workspace, "system-path"))
		path = string(data)
		if path != "" {
			break
		}
		select {
		case err := <-done:
			t.Fatalf("CLI exited before stop: %v", err)
		case <-time.After(5 * time.Millisecond):
		}
	}
	if path == "" {
		t.Fatal("CLI did not start")
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatal(err)
	}
	if !app.StopCLI() {
		t.Fatal("CLI not stopped")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("prompt survived stop: %v", err)
	}
	select {
	case err := <-done:
		if err == nil {
			t.Fatal("stopped chat reported success")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("chat did not return after stop")
	}
}
