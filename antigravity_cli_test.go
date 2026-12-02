package main

import (
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestAntigravityPrintChat(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("test CLI uses a POSIX shell")
	}
	workspace := canonicalTestPath(t, t.TempDir())
	binary := filepath.Join(workspace, "mock-agy")
	const script = `#!/bin/sh
set -eu
printf '%s\n' "$@" > args
while [ "$#" -gt 0 ]; do
  if [ "$1" = "--add-dir" ]; then
    printf '%s' "$2" > directory
    cat "$2/0-0.pdf" > file-copy
    break
  fi
  shift
done
cat > turn.json
printf '%s\n' '{"event":"step_update","step_update":{"step_index":1,"step_type":"agent_response","text_delta":"Checking."}}' '{"event":"step_update","step_update":{"step_index":2,"step_type":"tool","text_delta":"hidden"}}' '{"event":"step_update","step_update":{"step_index":3,"step_type":"agent_response","text_delta":"Fou"}}' '{"event":"result","result":{"status":"SUCCESS","response":"Found it.","conversation_id":"055a398f-db14-4c5f-abbb-1bf03f8120a7"}}'
`
	if err := os.WriteFile(binary, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	app := NewApp()
	app.workspaceState = testWorkspaceState(t, workspace)
	read := func(name string) string {
		t.Helper()
		data, err := os.ReadFile(filepath.Join(workspace, name))
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	const id = "055a398f-db14-4c5f-abbb-1bf03f8120a7"
	for _, sessionID := range []string{"__continue__", id} {
		request := ChatRequest{Provider: "cli", CLIType: "antigravity", CLIPath: binary, CLISessionID: sessionID, SystemPrompt: "system instructions", Messages: []ChatMessage{
			{Role: "user", Content: "old message", Attachments: []ChatAttachment{
				{Name: "../../outside.pdf", MimeType: "application/pdf", Data: "cGRm"},
				{Name: "old.txt", MimeType: "text/plain", Data: "b2xk"},
			}},
			{Role: "user", Content: "current%literal%", Attachments: []ChatAttachment{{Name: "now.md", MimeType: "text/plain", Data: "5pel5pys6Kqe"}}},
		}}
		result, err := app.Chat(request)
		if err != nil || result.Content != "Checking.\n\nFound it." || result.CLISessionID != id {
			t.Fatalf("reply=%#v err=%v", result, err)
		}
		args, input := read("args"), read("turn.json")
		if !strings.Contains(args, "--input-format\nstream-json") || !strings.Contains(args, "--disable-slash-commands") || strings.Contains(args, "current%literal%") {
			t.Fatalf("args=%q", args)
		}
		resumed := sessionID == id
		if strings.Contains(args, "--conversation\n"+id) != resumed || strings.Contains(args, "--continue") ||
			!strings.Contains(input, "system instructions") || strings.Contains(input, "old message") == resumed || strings.Contains(input, "old.txt") == resumed {
			t.Fatalf("session %s: args=%q, input=%q", sessionID, args, input)
		}
		if !strings.Contains(input, "current%literal%") || !strings.Contains(input, "日本語") || !strings.Contains(input, "../../outside.pdf") || read("file-copy") != "pdf" {
			t.Fatalf("unexpected input: %s", input)
		}
		if _, err := os.Stat(read("directory")); !os.IsNotExist(err) {
			t.Fatalf("temporary directory retained: %v", err)
		}
	}
}

func TestAntigravityAttachmentBudgetAndFailure(t *testing.T) {
	file := ChatAttachment{Name: "note", MimeType: "text/plain", Data: "dGV4dA=="}
	request := ChatRequest{Messages: []ChatMessage{
		{Role: "user", Attachments: []ChatAttachment{file}},
		{Role: "user", Attachments: []ChatAttachment{file}},
		{Role: "user", Attachments: []ChatAttachment{file}},
	}}
	prompt, dir, err := antigravityPrompt(request, false, 8)
	if err != nil || dir != "" || strings.Count(prompt, "Earlier attachment omitted") != 1 || strings.Count(prompt, "note\ntext") != 2 {
		t.Fatalf("prompt=%q dir=%q err=%v", prompt, dir, err)
	}
	for _, tc := range []struct{ input, want string }{
		{`{"event":"result","result":{"status":"ERROR","error":"quota exceeded"}}`, "quota exceeded"},
		{`{"event":"step_update"}`, "no final result"},
	} {
		if _, err := NewApp().readAntigravityPrint(request, strings.NewReader(tc.input)); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Fatalf("error=%v want=%s", err, tc.want)
		}
	}
}

func TestVerifyAntigravityProtocolAndLogin(t *testing.T) {
	if _, err := findNodeBinary(); err != nil {
		t.Skip("JavaScript CLI fixture requires Node.js")
	}
	const script = `
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.AGY_TEST_LOG, args.join(" ") + "\n");
if (args[0] === "--help") {
  process[process.env.AGY_TEST_OUTPUT].write(process.env.AGY_TEST_HELP);
} else if (args[0] === "--version") {
  console.log("1.5.21");
} else {
  const message = JSON.parse(fs.readFileSync(0, "utf8"));
  if (message.event !== "user" || !message.message.content) process.exit(1);
  console.log("warning: update available");
  console.log(JSON.stringify({event:"result", result:JSON.parse(process.env.AGY_TEST_RESULT)}));
}
`
	const current = "--input-format --output-format --disable-slash-commands"
	for _, tc := range []struct {
		name, output, help, reply, stage, errorText string
		ok                                          bool
	}{
		{"old stdout", "stdout", "--print --continue", "", "protocol", "agy update", false},
		{"old stderr", "stderr", "--input-format --output-format", "", "protocol", "agy update", false},
		{"login rejected", "stderr", current, `{"status":"ERROR","error":"not authenticated"}`, "login", "not authenticated", false},
		{"empty success", "stdout", current, `{"status":"SUCCESS","response":""}`, "login", "no response", false},
		{"verified", "stderr", current, `{"status":"SUCCESS","response":"OK"}`, "login", "", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			binary, log := filepath.Join(dir, "mock agy.js"), filepath.Join(dir, "calls")
			if err := os.WriteFile(binary, []byte(script), 0600); err != nil {
				t.Fatal(err)
			}
			t.Setenv("AGY_TEST_LOG", log)
			t.Setenv("AGY_TEST_OUTPUT", tc.output)
			t.Setenv("AGY_TEST_HELP", tc.help)
			t.Setenv("AGY_TEST_RESULT", tc.reply)
			result, err := NewApp().VerifyCLI("antigravity", binary)
			if err != nil || result.Success != tc.ok || result.Stage != tc.stage || !strings.Contains(result.Error, tc.errorText) {
				t.Fatalf("result=%#v err=%v", result, err)
			}
			calls, err := os.ReadFile(log)
			if err != nil {
				t.Fatal(err)
			}
			want := "--help\n"
			if tc.stage == "login" {
				want += "--input-format stream-json --output-format stream-json --disable-slash-commands\n"
			}
			if tc.ok {
				want += "--version\n"
				if result.Version != "1.5.21" {
					t.Fatalf("version=%q", result.Version)
				}
			}
			if string(calls) != want {
				t.Fatalf("calls=%q, want %q", calls, want)
			}
		})
	}
}

func TestAntigravityFinalTextAfterProgress(t *testing.T) {
	const prefix = `warning: update available
{"event":"step_update","step_update":{"step_type":"agent_response","step_index":2,"text_delta":"Checking."}}
`
	for _, tc := range []struct{ response, want string }{
		{"", "Checking."}, {"Checking.", "Checking."}, {"Checking. Done.", "Checking. Done."},
		{"Found it.", "Checking.\n\nFound it."},
	} {
		stream := prefix + `{"event":"result","result":{"status":"SUCCESS","response":"` + tc.response + `"}}`
		got, err := NewApp().readAntigravityPrint(ChatRequest{}, strings.NewReader(stream))
		if err != nil || got.Content != tc.want {
			t.Fatalf("final=%q got=%#v err=%v", tc.response, got, err)
		}
	}
}

// A descendant that inherits stdout keeps the pipe open after the CLI exits.
func TestCLIPrintReadersReturnAtFinalFrameWithoutEOF(t *testing.T) {
	cases := map[string]struct {
		read  func(*App, ChatRequest, io.Reader) (*ChatResult, error)
		frame string
	}{
		"claude":      {(*App).readClaudePrint, `{"type":"result","subtype":"success","result":"done"}`},
		"antigravity": {(*App).readAntigravityPrint, `{"event":"result","result":{"status":"SUCCESS","response":"done"}}`},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			reader, writer := io.Pipe()
			defer writer.Close()
			go func() { _, _ = io.WriteString(writer, tc.frame+"\n") }()
			done := make(chan *ChatResult, 1)
			go func() {
				result, err := tc.read(NewApp(), ChatRequest{}, reader)
				if err != nil {
					t.Error(err)
				}
				done <- result
			}()
			select {
			case result := <-done:
				if result == nil || result.Content != "done" {
					t.Fatalf("result = %#v", result)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("reader waited for EOF after the final frame")
			}
		})
	}
}
