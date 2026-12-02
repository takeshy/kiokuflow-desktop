package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

type CLIVerifyResult struct {
	Stage   string `json:"stage,omitempty"`
	Success bool   `json:"success"`
	Path    string `json:"path,omitempty"`
	Version string `json:"version,omitempty"`
	Error   string `json:"error,omitempty"`
}

type CLIModelOption struct {
	ID          string `json:"id"`
	DisplayName string `json:"displayName"`
}

func parseCodexModelsCatalog(output []byte) ([]CLIModelOption, error) {
	var catalog struct {
		Models []struct {
			Slug        string `json:"slug"`
			DisplayName string `json:"display_name"`
			Visibility  string `json:"visibility"`
		} `json:"models"`
	}
	if err := json.Unmarshal(output, &catalog); err != nil {
		return nil, fmt.Errorf("invalid Codex model catalog: %w", err)
	}
	models := make([]CLIModelOption, 0, len(catalog.Models))
	for _, model := range catalog.Models {
		if strings.TrimSpace(model.Slug) == "" || (model.Visibility != "" && model.Visibility != "list") {
			continue
		}
		displayName := strings.TrimSpace(model.DisplayName)
		if displayName == "" {
			displayName = model.Slug
		}
		models = append(models, CLIModelOption{ID: model.Slug, DisplayName: displayName})
	}
	return models, nil
}

type cliInvocation struct {
	Command string
	Args    []string
}

func (a *App) SelectCLIPath() (string, error) {
	return a.openFileDialog("Select CLI executable", []application.FileFilter{
		{DisplayName: "CLI programs", Pattern: "*.exe;*.js;*.cmd;*.bat;*"},
		{DisplayName: "All files", Pattern: "*.*"},
	})
}

func (a *App) VerifyCLI(kind, customPath string) (*CLIVerifyResult, error) {
	if kind == "antigravity" {
		return a.verifyAntigravity(customPath), nil
	}
	invocation, err := resolveCLI(kind, customPath, []string{"--version"})
	if err != nil {
		return &CLIVerifyResult{Success: false, Error: err.Error()}, nil
	}
	ctx, cancel := context.WithTimeout(a.ctx, 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, invocation.Command, invocation.Args...)
	configureCLIProcess(cmd)
	output, err := cmd.CombinedOutput()
	if ctx.Err() == context.DeadlineExceeded {
		return &CLIVerifyResult{Success: false, Path: invocation.Command, Error: "CLI version check timed out"}, nil
	}
	if err != nil {
		return &CLIVerifyResult{Success: false, Path: invocation.Command, Error: cliError(kind, err, string(output))}, nil
	}
	if kind == "codex" {
		appServer, resolveErr := resolveCLI(kind, customPath, []string{"app-server", "--help"})
		if resolveErr != nil {
			return &CLIVerifyResult{Success: false, Path: invocation.Command, Error: resolveErr.Error()}, nil
		}
		appServerCmd := exec.CommandContext(ctx, appServer.Command, appServer.Args...)
		configureCLIProcess(appServerCmd)
		if appServerOutput, appServerErr := appServerCmd.CombinedOutput(); appServerErr != nil {
			return &CLIVerifyResult{Success: false, Path: invocation.Command, Error: "Codex App Server is unavailable: " + cliError(kind, appServerErr, string(appServerOutput))}, nil
		}
	}
	return &CLIVerifyResult{Success: true, Path: invocation.Command, Version: strings.TrimSpace(string(output))}, nil
}

// ListCLIModels returns the visible model catalog exposed by Codex. Keeping
// this in the Go host also makes custom JavaScript entry points work on
// Windows, where invoking the CLI directly from the webview is not possible.
func (a *App) ListCLIModels(kind, customPath string) ([]CLIModelOption, error) {
	if kind != "codex" {
		return []CLIModelOption{}, nil
	}
	invocation, err := resolveCLI(kind, customPath, []string{"debug", "models"})
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(a.ctx, 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, invocation.Command, invocation.Args...)
	cmd.Env = buildCLIEnvironment()
	configureCLIProcess(cmd)
	output, err := cmd.CombinedOutput()
	if ctx.Err() == context.DeadlineExceeded {
		return nil, fmt.Errorf("Codex model catalog timed out")
	}
	if err != nil {
		return nil, fmt.Errorf("%s", cliError(kind, err, string(output)))
	}
	return parseCodexModelsCatalog(output)
}

func (a *App) chatCLI(request ChatRequest) (*ChatResult, error) {
	if request.CLIType == "codex" {
		return a.chatCodexAppServer(request)
	}
	if request.CLIType != "antigravity" && request.CLIType != "claude" {
		return nil, fmt.Errorf("unknown CLI provider: %s", request.CLIType)
	}
	var args []string
	var stdin io.Reader
	var tempPath string
	removeFiles := func() {
		if tempPath != "" {
			_ = os.RemoveAll(tempPath)
		}
	}
	defer removeFiles()
	readOutput := a.readClaudePrint
	if request.CLIType == "claude" {
		// Print mode receives one structured user turn on stdin, including replayed files.
		tools := ""
		switch requestFileToolMode(request) {
		case "all", "readOnly":
			tools = "Read,Glob,Grep"
		case "noSearch":
			tools = "Read"
		}
		args = []string{"-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--no-session-persistence", "--permission-mode", "dontAsk", "--tools", tools, "--strict-mcp-config", "--settings", `{"permissions":{"allow":["Read(./**)"],"blockReadsOutsideWorkingDirectories":true}}`}
		if request.Model != "" {
			args = append(args, "--model", request.Model)
		}
		if request.SystemPrompt != "" {
			promptFile, err := os.CreateTemp("", "kiokuflow-claude-system-*.txt")
			if err != nil {
				return nil, err
			}
			tempPath = promptFile.Name()
			_, err = promptFile.WriteString(request.SystemPrompt)
			closeErr := promptFile.Close()
			if err != nil {
				return nil, err
			}
			if closeErr != nil {
				return nil, closeErr
			}
			args = append(args, "--system-prompt-file", promptFile.Name())
		}
		input, err := json.Marshal(map[string]any{"type": "user", "message": map[string]any{"role": "user", "content": claudePrintContent(request.Messages, cliReplayAttachmentBudget)}})
		if err != nil {
			return nil, err
		}
		stdin = bytes.NewReader(append(input, '\n'))
	} else {
		args = antigravityChatArgs()
		resume := agyConversationID.MatchString(request.CLISessionID)
		if resume {
			args = append(args, "--conversation", request.CLISessionID)
		}
		prompt, directory, err := antigravityPrompt(request, resume, cliReplayAttachmentBudget)
		tempPath = directory
		if err != nil {
			return nil, err
		}
		if directory != "" {
			args = append(args, "--add-dir", directory)
		}
		input, err := json.Marshal(map[string]any{"event": "user", "message": map[string]string{"content": prompt}})
		if err != nil {
			return nil, err
		}
		stdin = bytes.NewReader(append(input, '\n'))
		readOutput = a.readAntigravityPrint
	}
	invocation, err := resolveCLI(request.CLIType, request.CLIPath, args)
	if err != nil {
		return nil, err
	}
	workingDirectory := a.GetWorkspacePath()
	if workingDirectory == "" {
		return nil, fmt.Errorf("active Workspace is not configured")
	}
	cmd := exec.CommandContext(request.context(a.ctx), invocation.Command, invocation.Args...)
	cmd.Dir = workingDirectory
	cmd.Stdin = stdin
	cmd.Env = buildCLIEnvironment()
	configureCLIProcess(cmd)
	var stderr bytes.Buffer
	cmd.Stderr = &limitedWriter{writer: &stderr, remaining: 4 * 1024 * 1024}
	a.cliMu.Lock()
	if a.cliCmd != nil {
		a.cliMu.Unlock()
		return nil, fmt.Errorf("another CLI request is already running")
	}
	events, err := cmd.StdoutPipe()
	if err == nil {
		cmd.Cancel = func() error {
			err := cmd.Process.Kill()
			// A descendant can inherit stdout after the CLI exits.
			_ = events.Close()
			removeFiles()
			return err
		}
		cmd.WaitDelay = time.Second
		err = cmd.Start()
	}
	if err != nil {
		a.cliMu.Unlock()
		return nil, err
	}
	a.cliCmd = cmd
	a.cliMu.Unlock()
	defer func() {
		a.cliMu.Lock()
		a.cliCmd = nil
		a.cliMu.Unlock()
	}()
	result, streamErr := readOutput(request, events)
	if streamErr != nil {
		_ = cmd.Process.Kill()
	}
	// The reader stops at the final frame. Drain the rest so the CLI never blocks
	// on a full pipe; Wait closes the pipe once the process exits, ending the copy.
	go func() { _, _ = io.Copy(io.Discard, events) }()

	if err := cmd.Wait(); err != nil {
		if stderr.Len() == 0 && streamErr != nil {
			return nil, streamErr
		}
		return nil, fmt.Errorf("%s", cliError(request.CLIType, err, stderr.String()))
	}
	return result, streamErr
}

const cliReplayAttachmentBudget = 16 * 1024 * 1024

func (file ChatAttachment) replaySize() int {
	if file.Text != nil && strings.HasPrefix(file.MimeType, "text/") {
		return base64.StdEncoding.EncodedLen(len(*file.Text))
	}
	return len(file.Data)
}

func (file ChatAttachment) decodedText() (string, error) {
	if file.Text != nil {
		return *file.Text, nil
	}
	data, err := base64.StdEncoding.DecodeString(file.Data)
	return string(data), err
}

// Build in reverse so recent files get priority, then restore transcript order.
func claudePrintContent(messages []ChatMessage, replayBudget int) []map[string]any {
	blocks := []map[string]any{}
	text := func(value string) { blocks = append(blocks, map[string]any{"type": "text", "text": value}) }
	for i := len(messages) - 1; i >= 0; i-- {
		message := messages[i]
		for j := len(message.Attachments) - 1; j >= 0; j-- {
			file := message.Attachments[j]
			size := file.replaySize()
			kind := ""
			switch {
			case strings.HasPrefix(file.MimeType, "image/"):
				kind = "image"
			case file.MimeType == "application/pdf":
				kind = "document"
			case strings.HasPrefix(file.MimeType, "text/"):
				kind = "text"
			}
			if kind == "" || (file.Data == "" && !(kind == "text" && file.Text != nil)) {
				text(fmt.Sprintf("Attachment unavailable: %s (%s)", file.Name, file.MimeType))
				continue
			}
			if i < len(messages)-1 && size > replayBudget {
				text(fmt.Sprintf("Earlier attachment omitted (size limit): %s (%s)", file.Name, file.MimeType))
				continue
			}
			if kind == "text" {
				content, err := file.decodedText()
				if err != nil {
					text(fmt.Sprintf("Attachment unavailable: %s (%s)", file.Name, file.MimeType))
					continue
				}
				text(fmt.Sprintf("--- BEGIN FILE: %s ---\n%s\n--- END FILE: %s ---", file.Name, content, file.Name))
			} else {
				blocks = append(blocks, map[string]any{"type": kind, "source": map[string]any{"type": "base64", "media_type": file.MimeType, "data": file.Data}})
				text(file.Name)
			}
			if i < len(messages)-1 {
				replayBudget -= size
			}
		}
		text(message.Role + ": " + message.Content)
	}
	slices.Reverse(blocks)
	return blocks
}

type claudeTextBlock struct {
	index int
	text  strings.Builder
}

type claudeStreamMessage struct {
	id     string
	text   strings.Builder
	blocks []*claudeTextBlock
}

func (m *claudeStreamMessage) block(index int) *claudeTextBlock {
	for _, block := range m.blocks {
		if block.index == index {
			return block
		}
	}
	block := &claudeTextBlock{index: index}
	m.blocks = append(m.blocks, block)
	return block
}

func (a *App) readClaudePrint(request ChatRequest, output io.Reader) (*ChatResult, error) {
	scanner := bufio.NewScanner(output)
	scanner.Buffer(make([]byte, 64*1024), 16*1024*1024)
	var thoughts strings.Builder
	messages := map[string]*claudeStreamMessage{}
	current := &claudeStreamMessage{}
	var spoken []*claudeStreamMessage
	index := -1
	pushText := func(m *claudeStreamMessage, value string) {
		if value == "" {
			return
		}
		chunk := value
		if m.text.Len() == 0 {
			if len(spoken) > 0 {
				chunk = "\n\n" + chunk
			}
			spoken = append(spoken, m)
		}
		m.text.WriteString(value)
		a.emitChatStream(request, "text", chunk, "")
	}
	for scanner.Scan() {
		var frame struct {
			Type, Subtype, Result string
			IsError               bool `json:"is_error"`
			Errors                []string
			Event                 struct {
				Type         string
				Message      struct{ ID string }
				Index        *int
				ContentBlock struct{ Type string } `json:"content_block"`
				Delta        struct{ Type, Text, Thinking string }
			}
			Message json.RawMessage
		}
		if err := json.Unmarshal(scanner.Bytes(), &frame); err != nil {
			// The CLI can print update or deprecation notices on stdout between frames.
			continue
		}
		switch frame.Type {
		case "stream_event":
			event := frame.Event
			switch event.Type {
			case "message_start":
				current = &claudeStreamMessage{id: event.Message.ID}
				messages[event.Message.ID] = current
				index = -1
			case "content_block_start":
				index++
				if event.Index != nil {
					index = *event.Index
				}
				if event.ContentBlock.Type == "text" {
					current.block(index)
				}
			}
			switch event.Delta.Type {
			case "text_delta":
				i := max(index, 0)
				if event.Index != nil {
					i = *event.Index
				}
				current.block(i).text.WriteString(event.Delta.Text)
				pushText(current, event.Delta.Text)
			case "thinking_delta":
				thoughts.WriteString(event.Delta.Thinking)
				a.emitChatStream(request, "thinking", event.Delta.Thinking, "")
			}
		case "assistant":
			var snapshot struct {
				ID      string
				Content []struct{ Type, Text string }
			}
			if err := json.Unmarshal(frame.Message, &snapshot); err != nil {
				return nil, fmt.Errorf("invalid Claude assistant snapshot: %w", err)
			}
			m := current
			if snapshot.ID != "" {
				if known := messages[snapshot.ID]; known != nil {
					m = known
				} else {
					if current.id != "" {
						current = &claudeStreamMessage{}
					}
					current.id = snapshot.ID
					m = current
					messages[snapshot.ID] = m
				}
			}
			for _, block := range snapshot.Content {
				if block.Type != "text" {
					continue
				}
				value := block.Text
				// The CLI repeats each completed text block without its stream index.
				if len(m.blocks) > 0 {
					value = strings.TrimPrefix(value, m.blocks[0].text.String())
					m.blocks = m.blocks[1:]
				}
				pushText(m, value)
			}
		case "result":
			if frame.IsError || (frame.Subtype != "" && frame.Subtype != "success") {
				detail := strings.Join(frame.Errors, "\n")
				if detail == "" {
					detail = frame.Result
				}
				if detail == "" {
					detail = frame.Subtype
				}
				return nil, fmt.Errorf("Claude CLI: %s", detail)
			}
			parts := make([]string, 0, len(spoken))
			for _, m := range spoken {
				parts = append(parts, m.text.String())
			}
			content := strings.Join(parts, "\n\n")
			// Result can repeat just the last assistant message after a tool call.
			if frame.Result != "" && frame.Result != content {
				switch {
				case len(spoken) == 0 || spoken[len(spoken)-1] != current:
					parts = append(parts, frame.Result)
				case !strings.HasSuffix(current.text.String(), frame.Result):
					parts[len(parts)-1] = frame.Result
				}
				content = strings.Join(parts, "\n\n")
			}
			// Return at the final frame: a descendant that inherited stdout can keep
			// the pipe open after the CLI exits, so EOF may never arrive.
			return &ChatResult{Content: content, Thinking: thoughts.String()}, nil
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	return nil, fmt.Errorf("Claude CLI returned no final result")
}

func (a *App) StopCLI() bool {
	a.cliMu.Lock()
	defer a.cliMu.Unlock()
	if a.cliCmd == nil || a.cliCmd.Process == nil {
		return false
	}
	if a.cliCmd.Cancel != nil {
		_ = a.cliCmd.Cancel()
	} else {
		_ = a.cliCmd.Process.Kill()
	}
	return true
}

type limitedWriter struct {
	writer    io.Writer
	remaining int64
}

func (w *limitedWriter) Write(data []byte) (int, error) {
	original := len(data)
	if w.remaining <= 0 {
		return original, nil
	}
	if int64(len(data)) > w.remaining {
		data = data[:w.remaining]
	}
	_, err := w.writer.Write(data)
	w.remaining -= int64(len(data))
	return original, err
}

func formatCLIHistory(messages []ChatMessage, systemPrompt string) string {
	parts := make([]string, 0, len(messages)+1)
	if strings.TrimSpace(systemPrompt) != "" {
		parts = append(parts, "System: "+systemPrompt)
	}
	for _, message := range messages {
		role := "Assistant"
		if message.Role == "user" {
			role = "User"
		}
		parts = append(parts, role+": "+message.Content)
	}
	return strings.Join(parts, "\n\n")
}

func latestUserMessage(messages []ChatMessage) string {
	for index := len(messages) - 1; index >= 0; index-- {
		if messages[index].Role == "user" {
			return messages[index].Content
		}
	}
	return ""
}

func resolveCLI(kind, customPath string, args []string) (*cliInvocation, error) {
	if customPath != "" {
		absolute, err := filepath.Abs(customPath)
		if err != nil {
			return nil, err
		}
		info, err := os.Stat(absolute)
		if err != nil || info.IsDir() {
			return nil, fmt.Errorf("CLI path is not a file: %s", absolute)
		}
		extension := strings.ToLower(filepath.Ext(absolute))
		if extension == ".js" {
			node, err := findNodeBinary()
			if err != nil {
				return nil, err
			}
			return &cliInvocation{Command: node, Args: append([]string{absolute}, args...)}, nil
		}
		if runtime.GOOS == "windows" && (extension == ".cmd" || extension == ".bat") {
			return nil, fmt.Errorf("select the package's .js entry point or standalone .exe instead of a .cmd/.bat wrapper")
		}
		return &cliInvocation{Command: absolute, Args: args}, nil
	}

	if runtime.GOOS == "windows" {
		if script := windowsNPMCLIScript(kind); script != "" {
			node, err := findNodeBinary()
			if err == nil {
				return &cliInvocation{Command: node, Args: append([]string{script}, args...)}, nil
			}
		}
		if kind == "antigravity" {
			if local := os.Getenv("LOCALAPPDATA"); local != "" {
				candidate := filepath.Join(local, "agy", "bin", "agy.exe")
				if fileExists(candidate) {
					return &cliInvocation{Command: candidate, Args: args}, nil
				}
			}
		}
	}
	commandName := map[string]string{"antigravity": "agy", "codex": "codex", "claude": "claude"}[kind]
	if commandName == "" {
		return nil, fmt.Errorf("unknown CLI provider: %s", kind)
	}
	command, err := exec.LookPath(commandName)
	if err != nil {
		return nil, fmt.Errorf("%s CLI not found in PATH", commandName)
	}
	if runtime.GOOS == "windows" {
		extension := strings.ToLower(filepath.Ext(command))
		if extension == ".cmd" || extension == ".bat" {
			return nil, fmt.Errorf("%s resolved to a shell wrapper; configure its .js entry point or standalone .exe", commandName)
		}
	}
	return &cliInvocation{Command: command, Args: args}, nil
}

func windowsNPMCLIScript(kind string) string {
	appData := os.Getenv("APPDATA")
	if appData == "" {
		return ""
	}
	relative := map[string]string{
		"claude": filepath.Join("@anthropic-ai", "claude-code", "cli.js"),
		"codex":  filepath.Join("@openai", "codex", "bin", "codex.js"),
	}[kind]
	if relative == "" {
		return ""
	}
	candidate := filepath.Join(appData, "npm", "node_modules", relative)
	if fileExists(candidate) {
		return candidate
	}
	return ""
}

func findNodeBinary() (string, error) {
	if node, err := exec.LookPath("node"); err == nil {
		return node, nil
	}
	home, _ := os.UserHomeDir()
	candidates := []string{
		filepath.Join(home, ".local", "share", "mise", "shims", "node"),
		filepath.Join(home, ".volta", "bin", "node"),
		filepath.Join(home, ".nodenv", "shims", "node"),
		"/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node",
	}
	if runtime.GOOS == "windows" {
		candidates = append([]string{filepath.Join(os.Getenv("ProgramFiles"), "nodejs", "node.exe")}, candidates...)
	}
	for _, candidate := range candidates {
		if fileExists(candidate) {
			return candidate, nil
		}
	}
	return "", fmt.Errorf("node executable not found")
}

func buildCLIEnvironment() []string {
	environment := make([]string, 0, len(os.Environ())+1)
	for _, item := range os.Environ() {
		if !strings.EqualFold(strings.SplitN(item, "=", 2)[0], "PATH") {
			environment = append(environment, item)
		}
	}
	home, _ := os.UserHomeDir()
	extra := []string{
		filepath.Join(home, ".local", "bin"), filepath.Join(home, ".bun", "bin"),
		filepath.Join(home, ".volta", "bin"), filepath.Join(home, ".nodenv", "shims"),
		filepath.Join(home, ".local", "share", "mise", "shims"),
	}
	pathValue := os.Getenv("PATH")
	return append(environment, "PATH="+strings.Join(append(extra, pathValue), string(os.PathListSeparator)))
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func cliError(kind string, runErr error, diagnostic string) string {
	diagnostic = strings.TrimSpace(diagnostic)
	if diagnostic != "" {
		return diagnostic
	}
	return fmt.Sprintf("%s CLI failed: %v", kind, runErr)
}
