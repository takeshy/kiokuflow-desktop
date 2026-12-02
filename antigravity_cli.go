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
	"regexp"
	"slices"
	"strings"
	"time"
)

var agyConversationID = regexp.MustCompile(`(?i)^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$`)
var agyFileExtension = regexp.MustCompile(`(?i)^\.[a-z0-9]{1,12}$`)

func antigravityChatArgs() []string {
	return []string{"--input-format", "stream-json", "--output-format", "stream-json", "--disable-slash-commands"}
}

func (a *App) verifyAntigravity(customPath string) *CLIVerifyResult {
	cli, err := resolveCLI("antigravity", customPath, nil)
	if err != nil {
		return &CLIVerifyResult{Error: err.Error()}
	}
	result := &CLIVerifyResult{Path: cli.Command}
	base := (ChatRequest{}).context(a.ctx)
	command := func(ctx context.Context, args ...string) *exec.Cmd {
		cmd := exec.CommandContext(ctx, cli.Command, append(slices.Clone(cli.Args), args...)...)
		cmd.Env = buildCLIEnvironment()
		cmd.WaitDelay = time.Second
		configureCLIProcess(cmd)
		return cmd
	}
	helpCtx, cancelHelp := context.WithTimeout(base, 30*time.Second)
	defer cancelHelp()
	help, err := command(helpCtx, "--help").CombinedOutput()
	if err != nil {
		result.Error = cliError("antigravity", err, string(help))
		if helpCtx.Err() != nil {
			result.Error = "agy --help: " + helpCtx.Err().Error()
		}
		return result
	}
	for _, flag := range []string{"--input-format", "--output-format", "--disable-slash-commands"} {
		if !bytes.Contains(help, []byte(flag)) {
			result.Stage = "protocol"
			result.Error = "Update the CLI with agy update, then verify again. This version does not support stream-json chat."
			return result
		}
	}
	// Run the login probe outside the user's Workspace, with no chat history or attachments.
	result.Stage = "login"
	dir, err := os.MkdirTemp("", "kiokuflow-agy-verify-*")
	if err != nil {
		result.Error = err.Error()
		return result
	}
	defer os.RemoveAll(dir)
	ctx, cancel := context.WithTimeout(base, 30*time.Second)
	defer cancel()
	cmd := command(ctx, antigravityChatArgs()...)
	cmd.Dir = dir
	cmd.Stdin = strings.NewReader(`{"event":"user","message":{"content":"Reply OK."}}` + "\n")
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &limitedWriter{writer: &stdout, remaining: 4 * 1024 * 1024}
	cmd.Stderr = &limitedWriter{writer: &stderr, remaining: 64 * 1024}
	runErr := cmd.Run()
	if ctx.Err() != nil {
		result.Error = ctx.Err().Error()
		return result
	}
	_, parseErr := a.readAntigravityPrint(ChatRequest{}, &stdout)
	if runErr != nil {
		result.Error = cliError("antigravity", runErr, stderr.String())
		if stderr.Len() == 0 && parseErr != nil {
			result.Error += ": " + parseErr.Error()
		}
		return result
	}
	if parseErr != nil {
		result.Error = parseErr.Error()
		return result
	}
	result.Success = true
	if version, err := command(ctx, "--version").CombinedOutput(); err == nil {
		result.Version = strings.TrimSpace(string(version))
	}
	return result
}

// The caller owns directory even on error, so partial requests are cleaned up.
func antigravityPrompt(request ChatRequest, resume bool, budget int) (prompt, directory string, err error) {
	var parts []string
	for i := len(request.Messages) - 1; i >= 0; i-- {
		m := request.Messages[i]
		current := i == len(request.Messages)-1
		for j := len(m.Attachments) - 1; j >= 0; j-- {
			file := m.Attachments[j]
			isText := strings.HasPrefix(file.MimeType, "text/")
			if resume && !current && isText {
				continue
			}
			if file.Data == "" && !(isText && file.Text != nil) {
				msg := fmt.Sprintf("Attachment unavailable: %s", file.Name)
				if current {
					return "", directory, fmt.Errorf("%s", msg)
				}
				parts = append(parts, msg)
				continue
			}
			if !current && file.replaySize() > budget {
				parts = append(parts, "Earlier attachment omitted (size limit): "+file.Name)
				continue
			}
			if !current {
				budget -= file.replaySize()
			}
			if isText {
				content, err := file.decodedText()
				if err != nil {
					return "", directory, fmt.Errorf("attachment %s: %w", file.Name, err)
				}
				parts = append(parts, file.Name+"\n"+content)
				continue
			}
			if directory == "" {
				directory, err = os.MkdirTemp("", "kiokuflow-agy-*")
				if err != nil {
					return "", directory, err
				}
			}
			ext := filepath.Ext(file.Name)
			if !agyFileExtension.MatchString(ext) {
				ext = ""
			}
			path := filepath.Join(directory, fmt.Sprintf("%d-%d%s", i, j, ext))
			data, err := base64.StdEncoding.DecodeString(file.Data)
			if err != nil {
				return "", directory, fmt.Errorf("attachment %s: %w", file.Name, err)
			}
			if err := os.WriteFile(path, data, 0600); err != nil {
				return "", directory, err
			}
			parts = append(parts, fmt.Sprintf("Read the attached file %q (%s) at %q.", file.Name, file.MimeType, path))
		}
		if current || !resume {
			role := "Assistant"
			if m.Role == "user" {
				role = "User"
			}
			parts = append(parts, role+": "+m.Content)
		}
	}
	// Send the instructions on resumed turns too: they carry per-turn content
	// (skills, retrieved context, the date) that agy's transcript would hold stale.
	if request.SystemPrompt != "" {
		parts = append(parts, "System: "+request.SystemPrompt)
	}
	slices.Reverse(parts)
	return strings.Join(parts, "\n\n"), directory, nil
}

func (a *App) readAntigravityPrint(request ChatRequest, output io.Reader) (*ChatResult, error) {
	scanner := bufio.NewScanner(output)
	scanner.Buffer(make([]byte, 64*1024), 16*1024*1024)
	var text strings.Builder
	lastStep, stepStart := -1, 0
	for scanner.Scan() {
		if len(strings.TrimSpace(scanner.Text())) == 0 {
			continue
		}
		var frame struct {
			Event string
			Step  struct {
				Type  string `json:"step_type"`
				Index int    `json:"step_index"`
				Delta string `json:"text_delta"`
			} `json:"step_update"`
			Result struct {
				Status, Error, Response string
				ID                      string `json:"conversation_id"`
			}
		}
		if err := json.Unmarshal(scanner.Bytes(), &frame); err != nil {
			// agy can print update warnings on stdout between protocol events.
			continue
		}
		switch frame.Event {
		case "step_update":
			step := frame.Step
			if step.Type != "agent_response" || step.Delta == "" {
				continue
			}
			separator := ""
			if step.Index != lastStep {
				if text.Len() > 0 {
					separator = "\n\n"
				}
				text.WriteString(separator)
				stepStart = text.Len()
				lastStep = step.Index
			}
			text.WriteString(step.Delta)
			a.emitChatStream(request, "text", separator+step.Delta, "")
		case "result":
			r := frame.Result
			if r.Status != "SUCCESS" {
				if r.Error == "" {
					r.Error = "unsuccessful result: " + r.Status
				}
				return nil, fmt.Errorf("Antigravity CLI: %s", r.Error)
			}
			content := text.String()
			if r.Response == "" && content == "" {
				return nil, fmt.Errorf("Antigravity CLI returned no response")
			}
			tail, matches := strings.CutPrefix(r.Response, content[stepStart:])
			if !matches && r.Response != "" {
				tail = "\n\n" + r.Response
			}
			if tail != "" {
				a.emitChatStream(request, "text", tail, "")
				content += tail
			}
			result := &ChatResult{Content: content}
			if agyConversationID.MatchString(r.ID) {
				result.CLISessionID = r.ID
			}
			// Return at the final event: a descendant that inherited stdout can keep
			// the pipe open after agy exits, so EOF may never arrive.
			return result, nil
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	return nil, fmt.Errorf("Antigravity CLI returned no final result")
}
