import type { ChatMessage } from "../lib/wailsBackend";

type ContextFile = { path: string; content: string };

// Resolve from the visible attachments, never from the live editor content.
// The returned copy also keeps an in-flight turn stable if the editor changes.
export function attachedActiveFile(
  activePath: string | undefined,
  attachments: readonly ContextFile[],
): ContextFile | null {
  const file = attachments.find((item) => item.path === activePath);
  return file ? { path: file.path, content: file.content } : null;
}

function pdfReferenceContext(message: ChatMessage) {
  const prompt = message.promptText ?? message.content;
  const references = message.attachedFiles?.filter(file => file.workspacePdfReference && file.content !== undefined) ?? [];
  if (!references.length) return prompt;
  const paths = references.map(file => JSON.stringify(file.path)).join(", ");
  return `${prompt}\n\nReferenced Workspace PDF: ${paths}. For questions about this PDF, read the requested pages with the available file tools. For read_file, set startPage and endPage to the same number for a single page. For a named section, use read_pdf_outline if available, or locate its headings from the contents and page ranges. Include subsections and check the boundary page for the next heading at the same or higher level. Use only the requested section.`;
}

function contextMessage(text: string, files: ContextFile[]): string {
  const textFiles = files.filter((file) => !file.content.startsWith("data:"));
  if (textFiles.length === 0) return text;
  const context = textFiles.map((file) =>
    `\n--- BEGIN FILE: ${file.path} ---\n${file.content}\n--- END FILE: ${file.path} ---`
  ).join("\n");
  return `${text}\n\nThe following Workspace files are attached as context:${context}`;
}

function attachedChatAttachments(files: ContextFile[]) {
  return files.flatMap((file) => {
    const match = file.content.match(/^data:([^;,]+);base64,([\s\S]+)$/);
    return match
      ? [{
        name: file.path.split("/").at(-1) || file.path,
        mimeType: match[1],
        data: match[2],
      }]
      : [];
  });
}

export function chatMessageForRequest(message: ChatMessage): ChatMessage {
  const files = (message.attachedFiles ?? []).flatMap(file =>
    !file.workspacePdfReference && typeof file.content === "string" ? [{ path: file.path, content: file.content }] : []);
  const attachments = attachedChatAttachments(files);
  return {
    role: message.role,
    content: contextMessage(pdfReferenceContext(message), files),
    attachments: attachments.length ? attachments : message.attachments,
    thinking: message.thinking,
    toolHistory: message.toolHistory,
  };
}

// API providers receive earlier turns' files with every request. Keep the
// latest turn whole, drop earlier snapshots repeated by a newer turn (such as
// the active note attached on every turn), and replay the rest newest-first
// within a budget so a large file is not re-sent until the provider rejects it.
// Files past the budget are left out like a missing snapshot, without naming
// them, so the model is not led to read a newer copy from the Workspace.
export const API_REPLAY_ATTACHMENT_BUDGET = 4 * 1024 * 1024;

export function limitReplayedAttachments(
  history: readonly ChatMessage[],
  budget = API_REPLAY_ATTACHMENT_BUDGET,
): ChatMessage[] {
  const newer = new Map<string, string[]>();
  let remaining = budget;
  const result = [...history];
  for (let i = history.length - 1; i >= 0; i--) {
    const message = history[i];
    if (!message.attachedFiles?.length) continue;
    const latest = i === history.length - 1;
    const files = message.attachedFiles.flatMap(file => {
      if (file.content === undefined) return [file];
      const seen = newer.get(file.path) ?? [];
      if (!latest && seen.includes(file.content)) return [];
      newer.set(file.path, [...seen, file.content]);
      if (latest) return [file];
      if (file.content.length > remaining) return [{ ...file, content: undefined }];
      remaining -= file.content.length;
      return [file];
    });
    result[i] = { ...message, attachedFiles: files };
  }
  return result;
}

// Keep file boundaries intact so the CLI host can budget earlier turns,
// including when a skill appends another turn to this request.
export function cliPrintMessageForRequest(message: ChatMessage): ChatMessage {
  const legacy = [...(message.attachments ?? [])];
  const attachments = (message.attachedFiles ?? []).filter(file => !file.workspacePdfReference).map(file => {
    const index = legacy.findIndex(item => item.name === file.name || item.name === file.path);
    const saved = index < 0 ? undefined : legacy.splice(index, 1)[0];
    if (file.content === undefined) {
      return saved ?? { name: file.path, mimeType: file.mimeType ?? file.type, data: "" };
    }
    const binary = file.content.match(/^data:([^;,]+);base64,([\s\S]*)$/);
    if (binary) return { name: file.path, mimeType: binary[1], data: binary[2] };
    return { name: file.path, mimeType: "text/plain", text: file.content, data: "" };
  });
  return {
    role: message.role,
    content: pdfReferenceContext(message),
    attachments: [...attachments, ...legacy],
    thinking: message.thinking,
    toolHistory: message.toolHistory,
  };
}

export function hasGoogleSearchHistory(messages: readonly ChatMessage[]): boolean {
  return messages.some(message => message.role === "assistant" && !message.externalSearchProvider &&
    (message.provider === "gemini" || message.provider === "vertex") &&
    (message.webSearchUsed || !!message.webSearchSources?.length));
}
