package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	pdfsplit "github.com/takeshy/minipdfsplit"
)

// pdfDelivery says how a PDF read by a file tool reaches the model. Providers whose
// request builder has no document part fall back to the extracted text layer, which
// loses layout and scanned pages but is still readable.
type pdfDelivery int

const (
	pdfExtractText pdfDelivery = iota
	pdfAttach
)

// Base64 of a PDF inflates by 4/3 and providers cap a whole request near 32 MB.
const maxNativePdfBytes = 15 * 1024 * 1024

// Leave headroom for tool messages and provider-specific envelopes below a
// 32 MiB request. Measure the previous wire payload only when a PDF is read.
const maxPdfResumeBytes = 24 * 1024 * 1024

type pdfToolBudget struct {
	previousRequest map[string]any
	remaining       int
}

func newPdfToolBudget(payload map[string]any) *pdfToolBudget {
	return &pdfToolBudget{previousRequest: payload, remaining: maxPdfResumeBytes}
}

func (b *pdfToolBudget) admit(result any) any {
	if b == nil {
		return result
	}
	pdf, ok := result.(*PdfToolResult)
	if !ok {
		for _, media := range toolResultAttachments(result) {
			b.remaining -= len(media.Data)
		}
		return result
	}
	if b.previousRequest != nil {
		encoded, err := json.Marshal(b.previousRequest)
		if err != nil {
			return map[string]any{"error": "Could not measure the PDF request size."}
		}
		b.remaining -= len(encoded)
		b.previousRequest = nil
	}
	size := 0
	for _, media := range pdf.attachments {
		size += len(media.Data)
	}
	if size > b.remaining {
		return map[string]any{"path": pdf.Path, "success": false, "retryable": true, "error": "This PDF excerpt exceeds the remaining request budget. Try fewer pages using startPage and endPage. If even one page does not fit, use a new chat."}
	}
	b.remaining -= size
	return result
}

// PdfToolResult is a read_file result whose document reaches the model as a native
// attachment. The payload is unexported so it never lands in the tool result JSON;
// the provider loop lifts it out with toolResultAttachments and sends it separately.
type PdfToolResult struct {
	Path        string `json:"path"`
	FileName    string `json:"fileName"`
	Note        string `json:"note"`
	StartPage   int    `json:"startPage,omitempty"`
	EndPage     int    `json:"endPage,omitempty"`
	attachments []ChatAttachment
}

func (r *PdfToolResult) toolAttachments() []ChatAttachment {
	if r == nil {
		return nil
	}
	return r.attachments
}

// pdfPageRange is the inclusive 1-based page selection a file tool call asked for.
// Zero means "not given": Start defaults to the first page, End to the last.
type pdfPageRange struct {
	Start int
	End   int
}

func (r pdfPageRange) isSet() bool { return r.Start > 0 || r.End > 0 }

// resolve clamps the range to a document of totalPages pages. A start past the end
// is an error since the caller asked for pages that do not exist.
func (r pdfPageRange) resolve(totalPages int, workspacePath string) (int, int, error) {
	from := r.Start
	if from < 1 {
		from = 1
	}
	if from > totalPages {
		return 0, 0, fmt.Errorf("startPage %d exceeds the %d pages of %q", from, totalPages, workspacePath)
	}
	to := r.End
	if to < 1 || to > totalPages {
		to = totalPages
	}
	return from, to, nil
}

// pdfPageRangeFromArgs reads startPage and endPage from tool arguments. Models send
// numbers, but some quote them, so numeric strings are accepted too.
func pdfPageRangeFromArgs(args map[string]any) (pdfPageRange, error) {
	page := func(key string) (int, error) {
		raw, present := args[key]
		if !present || raw == nil {
			return 0, nil
		}
		var value float64
		switch typed := raw.(type) {
		case float64:
			value = typed
		case string:
			trimmed := strings.TrimSpace(typed)
			if trimmed == "" {
				return 0, nil
			}
			parsed, err := strconv.ParseFloat(trimmed, 64)
			if err != nil {
				return 0, fmt.Errorf("%s must be a positive integer", key)
			}
			value = parsed
		default:
			return 0, fmt.Errorf("%s must be a positive integer", key)
		}
		if value != math.Trunc(value) || value < 1 {
			return 0, fmt.Errorf("%s must be a positive integer", key)
		}
		return int(value), nil
	}
	start, err := page("startPage")
	if err != nil {
		return pdfPageRange{}, err
	}
	end, err := page("endPage")
	if err != nil {
		return pdfPageRange{}, err
	}
	if start > 0 && end > 0 && start > end {
		return pdfPageRange{}, fmt.Errorf("startPage must be less than or equal to endPage")
	}
	return pdfPageRange{Start: start, End: end}, nil
}

// pdfPagesAttachmentName names the excerpt pulled out of a PDF so that the same
// range read twice in a round dedupes, while different ranges stay distinct.
func pdfPagesAttachmentName(fileName string, from, to int) string {
	stem := strings.TrimSuffix(fileName, filepath.Ext(fileName))
	return fmt.Sprintf("%s (pages %d-%d).pdf", stem, from, to)
}

type toolResultAttacher interface {
	toolAttachments() []ChatAttachment
}

func toolResultAttachments(result any) []ChatAttachment {
	if carrier, ok := result.(toolResultAttacher); ok {
		return carrier.toolAttachments()
	}
	return nil
}

// MCP returns inline images inside its JSON content array. Keep a descriptive
// block in the text result and pass the bytes through the provider's media API.
type mcpImageResult struct {
	result map[string]any
	images []ChatAttachment
}

func (r mcpImageResult) MarshalJSON() ([]byte, error)      { return json.Marshal(r.result) }
func (r mcpImageResult) toolAttachments() []ChatAttachment { return r.images }

func splitMCPImages(value any) any {
	result, ok := value.(map[string]any)
	if !ok {
		return value
	}
	blocks, _ := result["content"].([]any)
	var images []ChatAttachment
	for _, block := range blocks {
		item, _ := block.(map[string]any)
		if item["type"] != "image" {
			continue
		}
		mimeType, _ := item["mimeType"].(string)
		data, _ := item["data"].(string)
		delete(item, "data")
		if !strings.HasPrefix(mimeType, "image/") || data == "" || result["isError"] == true {
			continue
		}
		images = append(images, ChatAttachment{Name: fmt.Sprintf("MCP image %d", len(images)+1), MimeType: mimeType, Data: data})
	}
	if len(images) == 0 {
		return value
	}
	return mcpImageResult{result: result, images: images}
}

// One PDF read twice in a round only needs to be uploaded once.
func dedupeToolAttachments(attachments []ChatAttachment) []ChatAttachment {
	if len(attachments) < 2 {
		return attachments
	}
	seen := map[ChatAttachment]bool{}
	deduped := make([]ChatAttachment, 0, len(attachments))
	for _, attachment := range attachments {
		if !strings.HasPrefix(attachment.MimeType, "image/") {
			if seen[attachment] {
				continue
			}
			seen[attachment] = true
		}
		deduped = append(deduped, attachment)
	}
	return deduped
}

// readPdfToolResult loads a Workspace PDF as a native attachment. With a page range
// only those pages are sent, as one excerpt PDF, which also lets a file that is too
// large whole be read a few pages at a time. It returns an error when the selection
// is still too large to send, since there is no text-layer fallback here.
func readPdfToolResult(target, workspacePath string, pages pdfPageRange) (*PdfToolResult, error) {
	name := filepath.Base(workspacePath)
	if pages.isSet() {
		return readPdfPagesToolResult(target, workspacePath, name, pages)
	}
	info, err := os.Stat(target)
	if err != nil {
		return nil, err
	}
	if info.Size() > maxNativePdfBytes {
		return nil, fmt.Errorf("%q is %d MB, too large to send to the model (limit %d MB). Read it a few pages at a time with startPage and endPage, or ask the user to attach a smaller excerpt", workspacePath, info.Size()/(1024*1024), maxNativePdfBytes/(1024*1024))
	}
	bytes, err := os.ReadFile(target)
	if err != nil {
		return nil, err
	}
	return &PdfToolResult{
		Path:     workspacePath,
		FileName: name,
		Note:     fmt.Sprintf("The PDF %q is attached to this tool result as a document. Read it directly.", workspacePath),
		attachments: []ChatAttachment{{
			Name:     name,
			MimeType: "application/pdf",
			Data:     base64.StdEncoding.EncodeToString(bytes),
		}},
	}, nil
}

func readPdfPagesToolResult(target, workspacePath, name string, pages pdfPageRange) (*PdfToolResult, error) {
	bytes, err := os.ReadFile(target)
	if err != nil {
		return nil, err
	}
	totalPages, err := pdfsplit.PageCount(bytes)
	if err != nil {
		return nil, fmt.Errorf("read the pages of %q: %w", workspacePath, err)
	}
	from, to, err := pages.resolve(totalPages, workspacePath)
	if err != nil {
		return nil, err
	}
	excerpt, err := pdfsplit.ExtractPages(bytes, from, to)
	if err != nil {
		return nil, fmt.Errorf("extract pages %d-%d of %q: %w", from, to, workspacePath, err)
	}
	if len(excerpt) > maxNativePdfBytes {
		return nil, fmt.Errorf("pages %d-%d of %q are too large to send to the model (limit %d MB). Read a narrower page range", from, to, workspacePath, maxNativePdfBytes/(1024*1024))
	}
	return &PdfToolResult{
		Path:      workspacePath,
		FileName:  name,
		Note:      fmt.Sprintf("Pages %d-%d of the %d-page PDF %q are attached to this tool result as a document. Read it directly.", from, to, totalPages, workspacePath),
		StartPage: from,
		EndPage:   to,
		attachments: []ChatAttachment{{
			Name:     pdfPagesAttachmentName(name, from, to),
			MimeType: "application/pdf",
			Data:     base64.StdEncoding.EncodeToString(excerpt),
		}},
	}, nil
}

// openAIFileContentPart builds the Chat Completions "file" content part, which takes a
// base64 payload through file_data. Responses uses input_file with the same data URL.
func openAIFileContentPart(attachment ChatAttachment) map[string]any {
	return map[string]any{"type": "file", "file": map[string]any{
		"filename":  attachment.Name,
		"file_data": "data:" + attachment.MimeType + ";base64," + attachment.Data,
	}}
}

// Bound both the amount of text sent to the model and the number of pages
// decoded per tool call. ExtractText works on complete PDFs, so give it small
// excerpts of the requested range.
const (
	maxPdfTextBytes   = 16 * 1024
	maxPdfTextPages   = 32
	pdfTextBatchPages = 4
)

func extractPdfToolText(target, workspacePath string, pages pdfPageRange) (string, error) {
	data, err := os.ReadFile(target)
	if err != nil {
		return "", err
	}
	total, err := pdfsplit.PageCount(data)
	if err != nil {
		return "", fmt.Errorf("read pages of %q: %w", workspacePath, err)
	}
	from, to, err := pages.resolve(total, workspacePath)
	if err != nil {
		return "", err
	}
	var body strings.Builder
	last := from - 1
	limit := min(to, from+maxPdfTextPages-1)
	// Reserve room for the range header and continuation instructions.
	for first := from; first <= limit; first += pdfTextBatchPages {
		end := min(limit, first+pdfTextBatchPages-1)
		excerpt, err := pdfsplit.ExtractPages(data, first, end)
		if err != nil {
			return "", fmt.Errorf("read pages %d-%d of %q: %w", first, end, workspacePath, err)
		}
		batch, err := pdfsplit.ExtractText(excerpt)
		if err != nil {
			return "", fmt.Errorf("extract text from pages %d-%d of %q: %w", first, end, workspacePath, err)
		}
		for _, page := range batch {
			number := first + page.Number - 1
			text := strings.TrimSpace(page.Text)
			if text == "" {
				text = "[No extractable text on this page. Use a PDF-capable model to inspect the page image.]"
			}
			label := fmt.Sprintf("\n\n[Page %d]\n", number)
			if body.Len()+len(label)+len(text) > maxPdfTextBytes-256 {
				if number == from {
					return "", fmt.Errorf("page %d of %q alone exceeds the text budget. Read this page with a PDF-capable model", number, workspacePath)
				}
				break
			}
			body.WriteString(label)
			body.WriteString(text)
			last = number
		}
		if last < end {
			break
		}
	}
	content := fmt.Sprintf("[Pages %d-%d of %d]%s", from, last, total, body.String())
	if last < to {
		content += fmt.Sprintf("\n\n[Range incomplete. Continue with startPage=%d and endPage=%d.]", last+1, to)
	}
	return content, nil
}
