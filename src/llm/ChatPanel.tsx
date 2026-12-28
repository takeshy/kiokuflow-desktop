import { chooseChatAdditions, type RoutingCandidate } from "./chatRouting";
import { useI18n } from "../i18n/context";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  AudioLines,
  BookOpen,
  Bot,
  Brain,
  Check,
  Database,
  FileCode2,
  GitFork,
  FileText,
  LayoutDashboard,
  Library,
  Mic,
  Paperclip,
  Plus,
  Search,
  Send,
  Settings2,
  Square,
  Volume2,
  Workflow as WorkflowIcon,
  Wrench,
  X,
} from "lucide-react";
import { MarkdownPreview } from "../components/MarkdownPreview";
import {
  clampReadAloudRate,
  cliSessionIdsAfterTurn,
  MAX_READ_ALOUD_RATE,
  MIN_READ_ALOUD_RATE,
  resolveSpeechSettings,
  usesNativeCliSession,
} from "./settings";
import { SpeechActivity } from "./SpeechActivity";
import { useChatSpeech } from "./useChatSpeech";
import { savedSearchProviders, searchInstructions, searchKey, searchProviders, searchWeb, webSearchTool } from "./externalSearch";
import { LiveConversation } from "./live/LiveConversation";
import {
  buildReadAloudSystemPrompt,
  stopReadingAloud,
  useAutoReadAloud,
  useReadAloudRate,
  whenReadingSettles,
} from "./readAloud";
import { openWorkspacePdf, pdfOutline, pdfOutlineTool } from "./openPdfOutline";
import { attachedActiveFile, chatMessageForRequest, cliPrintMessageForRequest, hasGoogleSearchHistory, limitReplayedAttachments } from "./chatFileContext";
import { speechShortcutLabel } from "./speechShortcut";
import {
  cancelChat,
  chat,
  type ChatAttachedFile,
  type ChatMessage,
  type ChatStreamEvent,
  listAgentPlugins,
  listCLIModels,
  listWorkspaceFiles,
  onChatFunctionLimitRequest,
  onChatStream,
  onChatToolRequest,
  onRAGSearchWarning,
  type PendingFileAction,
  readFile,
  readWorkspaceFile,
  readWorkspaceStateFile,
  resolveChatFunctionLimit,
  resolveChatTool,
  searchRAG,
  stopCLI,
  writeWorkspaceFile,
  writeWorkspaceStateFile,
} from "../lib/wailsBackend";
import { resolveAgentPluginMcpServers } from "../agentPlugins/manager";
import {
  buildSkillSystemPrompt,
  collectSkillWorkflows,
  discoverWorkspaceSkills,
  loadActiveSkillContents,
  skillWorkflowTool,
  type WorkspaceSkill,
} from "../skills/skills";
import { builtinFolderPath } from "../skills/builtinSkills";
import { executeWorkflow } from "../workflow/executor";
import { appendWorkflowHistory } from "../workflow/history";
import { parseWorkflowFile } from "../workflow/parser";
import {
  getWorkflowNodeSpec,
  getWorkflowSpecTool,
} from "../workflow/workflowSpec";
import { discoverMcpHttpTools, McpHttpClient } from "../mcp/httpClient";
import { discoverMcpStdioTools, McpStdioClient } from "../mcp/stdioClient";
import { inlineMcpImages } from "../mcp/resultContent";
import { mcpAppInfoFromResult } from "../mcp/appInfo";
import {
  appendPromptHistory,
  isCaretOnFirstLine,
  isCaretOnLastLine,
  loadPromptHistory,
  savePromptHistory,
} from "./promptHistory";
import { isEncryptedFile } from "../lib/hybridEncryption";
import {
  decryptHistoryPayload,
  encryptHistoryPayload,
  historyEncryptionPreferences,
  historySessionPassword,
} from "../lib/historyEncryption";
import { McpAppRenderer } from "../mcp/McpAppRenderer";
import {
  buildOkfSystemPrompt,
  discoverOkfBundles,
  fetchOkfDocument,
  getBuiltinOkfBundle,
  okfOntologyPath,
  type OkfBundle,
  okfDocumentTool,
} from "../okf/okf";
import { OkfSelector } from "../okf/OkfSelector";
import { useOntologyChat } from "../ontology/OntologyContext";
import { OntologyCards } from "../ontology/OntologyResult";
import { createOntologyContext, isOntologyCandidate, standaloneOntologyPrompt } from "../ontology/ontology-files";
import { isOntologyToolName, ONTOLOGY_TOOLS, runOntologyTool } from "../ontology/ontology-tools";
import {
  type ChatProvider,
  type ChatSettings,
  cliNames,
  type CLIType,
  type CodexReasoningEffort,
  configuredChatProviders,
  configuredModelOptions,
  activeChatModelOptions,
  assertChatModelEnabled,
  type FileToolMode,
  type GeminiReasoningEffort,
  type OpenAIReasoningEffort,
  resolveRAGSetting,
  selectConfiguredModel,
  selectedModelOptionKey,
} from "./settings";
import { applyFileActionAndRefresh, refreshWorkspaceTree } from "../lib/fileTreeEvents";
import { type FileRef, fileRef, fileRefFromBackendPath } from "../lib/fileRef";
import { type GroundingSource, groundingSourceLabel } from "./grounding";
import type { PluginSlashCommand } from "../plugins/types";
import { computeWorkflowLineDiff } from "../workflow/diff";
import { proposedPendingFileContent } from "./pendingFileAction";
import { resolveSlashCommand, skillsForSlashCommand } from "./slashCommands";
import { extractChatHtmlDocument } from "./chatHtmlPreview";
import { sanitizePreviewDocument } from "../lib/sanitizeHtml";
import { newSession, openNewChat, sessionID, type ChatDraftRequest, type ChatSession, type StoredChatHistory } from "./chatHistory";
import {
  chatRagWarnings,
  formatRagSearchToolResult,
  MAX_DYNAMIC_RAG_RESULTS,
  MAX_RAG_SEARCHES_PER_TURN,
  mergeRagSources,
  RAG_SEARCH_TOOL_NAME,
  ragSearchSystemPrompt,
  ragSearchTool,
} from "./chatRagTool";
import { buildNoDiscoverySystemPrompt } from "./chatNoDiscoveryPrompt";
import {
  ragQueryTitle,
  toolChipTitle,
  withToolDetail,
} from "./chatToolDetails";
import { chatExternalUrl, chatLocalFileRef } from "./chatLocalLink";

const CHAT_HISTORY_STATE_FILE = "chat-history";
const initializedHistoryScopes = new Set<string>();

interface AttachedFile {
  workspacePdfReference?: boolean;
  path: string;
  content: string;
  automatic?: boolean;
  rag?: boolean;
}

const providerNames: Record<ChatProvider, string> = {
  openai: "OpenAI / Compatible",
  gemini: "Google Gemini",
  vertex: "Vertex AI",
  anthropic: "Anthropic",
  cli: "Local agent",
};

const toolNames: Record<string, string> = {
  read_file: "Read file",
  read_note: "Read skill file",
  search_files: "Search files",
  list_files: "List files",
  propose_file_edit: "Edit file",
  create_note: "Create skill file",
  propose_file_rename: "Rename file",
  shell: "Shell",
  file_change: "File change",
  web_search: "Web search",
  image_view: "View image",
  run_skill_workflow: "Skill workflow",
  describe_ontology: "Describe ontology",
  classify_with_ontology: "Classify with ontology",
  validate_ontology: "Validate ontology",
  rag_search: "RAG search",
};

function assistantLabel(message: ChatMessage): string {
  const provider = message.provider && message.provider in providerNames
    ? providerNames[message.provider as ChatProvider]
    : message.provider;
  const cliModel =
    message.provider === "cli" && message.model && message.model in cliNames
      ? cliNames[message.model as CLIType]
      : message.model;
  if (provider && cliModel) return `${provider} · ${cliModel}`;
  return cliModel || provider || "AI";
}

function formatUsage(message: ChatMessage): string {
  const usage = message.usage;
  if (!usage) return "";
  const parts: string[] = [];
  if (usage.inputTokens !== undefined) {
    parts.push(`Input ${usage.inputTokens.toLocaleString()}`);
  }
  if (usage.outputTokens !== undefined) {
    parts.push(`Output ${usage.outputTokens.toLocaleString()}`);
  }
  if (usage.thinkingTokens !== undefined) {
    parts.push(`Thinking ${usage.thinkingTokens.toLocaleString()}`);
  }
  if (usage.totalTokens !== undefined) {
    parts.push(`Total ${usage.totalTokens.toLocaleString()}`);
  }
  if (usage.cachedTokens) {
    parts.push(`Cached ${usage.cachedTokens.toLocaleString()}`);
  }
  if (usage.toolUseTokens) {
    parts.push(`Tools ${usage.toolUseTokens.toLocaleString()}`);
  }
  return parts.join(" · ");
}

type PendingDiffLine = ReturnType<typeof computeWorkflowLineDiff>[number];

function pendingSplitRows(lines: PendingDiffLine[]) {
  const rows: Array<{
    left: PendingDiffLine | null;
    right: PendingDiffLine | null;
  }> = [];
  let index = 0;
  while (index < lines.length) {
    if (lines[index].type === "unchanged") {
      rows.push({ left: lines[index], right: lines[index] });
      index++;
      continue;
    }
    const removed: PendingDiffLine[] = [];
    const added: PendingDiffLine[] = [];
    while (index < lines.length && lines[index].type === "removed") {
      removed.push(lines[index++]);
    }
    while (index < lines.length && lines[index].type === "added") {
      added.push(lines[index++]);
    }
    for (let row = 0; row < Math.max(removed.length, added.length); row++) {
      rows.push({ left: removed[row] ?? null, right: added[row] ?? null });
    }
  }
  return rows;
}

function PendingFileDiff({
  lines,
  mode,
}: {
  lines: PendingDiffLine[];
  mode: "unified" | "split";
}) {
  if (mode === "unified") {
    return (
      <pre className="history-diff-pre pending-file-diff">
        {lines.map((line, index) => (
          <div key={index} className={`history-diff-line ${line.type}`}>
            <span className="history-diff-num">{line.oldLine ?? ""}</span>
            <span className="history-diff-num">{line.newLine ?? ""}</span>
            <span className="history-diff-sign">
              {line.type === "added" ? "+" : line.type === "removed" ? "−" : " "}
            </span>
            <span className="history-diff-text">{line.content || " "}</span>
          </div>
        ))}
      </pre>
    );
  }
  return (
    <pre className="history-diff-pre split pending-file-diff">
      {pendingSplitRows(lines).map((row, index) => (
        <div key={index} className="history-diff-split-row">
          <div className={`history-diff-split-cell ${row.left?.type ?? "empty"}`}>
            {row.left
              ? (
                <>
                  <span className="history-diff-num">{row.left.oldLine ?? ""}</span>
                  <span className="history-diff-sign">
                    {row.left.type === "removed" ? "−" : " "}
                  </span>
                  <span className="history-diff-text">{row.left.content || " "}</span>
                </>
              )
              : <span className="history-diff-text"> </span>}
          </div>
          <div className={`history-diff-split-cell ${row.right?.type ?? "empty"}`}>
            {row.right
              ? (
                <>
                  <span className="history-diff-num">{row.right.newLine ?? ""}</span>
                  <span className="history-diff-sign">
                    {row.right.type === "added" ? "+" : " "}
                  </span>
                  <span className="history-diff-text">{row.right.content || " "}</span>
                </>
              )
              : <span className="history-diff-text"> </span>}
          </div>
        </div>
      ))}
    </pre>
  );
}

function supportsNativeWebSearch(settings: ChatSettings): boolean {
  if (settings.provider === "gemini" || settings.provider === "vertex") {
    return true;
  }
  if (settings.provider === "cli") return false;
  if (
    /^(?:dall-e|gpt-image|grok-imagine-(?:image|video))/i.test(settings.model)
  ) {
    return false;
  }
  try {
    const host = new URL(settings.endpoint).hostname.toLowerCase();
    if (settings.provider === "anthropic") return host === "api.anthropic.com";
    return host === "api.openai.com" || host === "api.x.ai";
  } catch {
    return false;
  }
}

function usesOfficialOpenAIResponses(settings: ChatSettings): boolean {
  if (settings.provider !== "openai") return false;
  try {
    return new URL(settings.endpoint).hostname.toLowerCase() ===
      "api.openai.com";
  } catch {
    return false;
  }
}

function supportsChatFunctions(settings: ChatSettings): boolean {
  if (settings.provider === "openai" && settings.localFramework === "opencode") return false;
  return settings.provider !== "cli" || settings.cliType === "codex";
}

function sessionsForAppStart(
  scope: string,
  stored: StoredChatHistory,
): StoredChatHistory {
  if (initializedHistoryScopes.has(scope)) return stored;
  initializedHistoryScopes.add(scope);

  return openNewChat(stored, true);
}

function normalizeSessions(value: unknown): ChatSession[] {
  if (!Array.isArray(value) || !value.length) return [newSession()];
  return (value as ChatSession[]).map((session) => ({
    ...session,
    cliSessionIds: session.cliSessionIds ?? {},
    activeSkillPaths: Array.isArray(session.activeSkillPaths)
      ? session.activeSkillPaths
      : [],
    dismissedContextSkillPaths:
      Array.isArray(session.dismissedContextSkillPaths)
        ? session.dismissedContextSkillPaths.filter((path): path is string =>
          typeof path === "string"
        )
        : [],
    activeOkfBundleIds: Array.isArray(session.activeOkfBundleIds)
      ? session.activeOkfBundleIds.filter((id): id is string =>
        typeof id === "string"
      )
      : [],
    activeMcpServerNames: Array.isArray(session.activeMcpServerNames)
      ? session.activeMcpServerNames.filter((name): name is string =>
        typeof name === "string"
      )
      : null,
  }));
}

async function loadStoredSessions(): Promise<StoredChatHistory> {
  const raw = await readWorkspaceStateFile(CHAT_HISTORY_STATE_FILE);
  if (!raw) {
    const sessions = [newSession()];
    return { activeSessionId: sessions[0].id, sessions };
  }
  let content = raw;
  if (isEncryptedFile(raw)) {
    const password = historySessionPassword() ||
      prompt("Chat history is encrypted. Enter the history password.") || "";
    if (!password) throw new Error("Chat history remains locked.");
    content = await decryptHistoryPayload(raw, password);
  }
  const parsed = JSON.parse(content) as Partial<StoredChatHistory>;
  const sessions = normalizeSessions(parsed.sessions);
  return {
    lastSelectedSkillPaths: Array.isArray(parsed.lastSelectedSkillPaths)
      ? parsed.lastSelectedSkillPaths.filter((path): path is string => typeof path === "string")
      : undefined,
    activeSessionId: typeof parsed.activeSessionId === "string"
      ? parsed.activeSessionId
      : sessions[0].id,
    sessions,
  };
}

function titleFrom(text: string): string {
  const firstLine = text.replace(/\s+/g, " ").trim();
  return firstLine.length > 38
    ? `${firstLine.slice(0, 38)}…`
    : firstLine || "New chat";
}

// Attachment snapshots stay in memory for replay and forks within this app
// session. Saved history keeps only their names, so note text and binary data
// are never written to the history file; restored turns report them missing.
function messageForStorage(message: ChatMessage): ChatMessage {
  if (!message.attachedFiles?.some((file) => file.content !== undefined)) return message;
  return {
    ...message,
    attachedFiles: message.attachedFiles.map(({ content: _content, ...file }) => file),
  };
}

function attachedFileSummary(file: AttachedFile): ChatAttachedFile {
  const mimeType = file.content.match(/^data:([^;,]+);base64,/)?.[1];
  const type = mimeType?.startsWith("image/")
    ? "image"
    : mimeType === "application/pdf"
    ? "pdf"
    : mimeType?.startsWith("audio/")
    ? "audio"
    : mimeType?.startsWith("video/")
    ? "video"
    : mimeType
    ? "file"
    : "text";
  return {
    path: file.path,
    name: file.path.split(/[\\/]/).at(-1) || file.path,
    type: file.workspacePdfReference ? "pdf" : type,
    workspacePdfReference: file.workspacePdfReference,
    mimeType,
    automatic: file.automatic,
    content: file.content,
    rag: file.rag,
  };
}

async function processSkillMarkers(
  content: string,
  skills: WorkspaceSkill[],
  runWorkflow: (
    workflowId: string,
    variables: unknown,
  ) => Promise<Record<string, unknown>>,
): Promise<{ display: string; followUp?: string; toolsUsed: string[] }> {
  let display = content;
  const results: string[] = [], toolsUsed: string[] = [];
  for (const match of [...content.matchAll(/\[READ_SKILL:\s*(.+?)\]/g)]) {
    const requested = match[1].trim().toLowerCase();
    const skill = skills.find((item) =>
      item.name.toLowerCase() === requested ||
      (item.folderPath.split("/").pop() || "").toLowerCase() === requested
    );
    const value = skill
      ? `Skill "${skill.name}" instructions:\n${skill.instructions}`
      : `Unknown skill: ${match[1].trim()}. Available: ${
        skills.map((item) => item.name).join(", ")
      }`;
    display = display.replace(
      match[0],
      skill
        ? `**Skill loaded: ${skill.name}**`
        : `**Skill read failed: ${match[1].trim()}**`,
    );
    results.push(value);
  }
  for (
    const match of [
      ...content.matchAll(/\[RUN_WORKFLOW:\s*(.+?)\](?:\((\{[\s\S]*?\})\))?/g),
    ]
  ) {
    const workflowId = match[1].trim();
    let variables: unknown = match[2] || "";
    if (typeof variables === "string" && variables) {
      try {
        variables = JSON.parse(variables);
      } catch { /* runtime returns a useful invalid-input error */ }
    }
    const result = await runWorkflow(workflowId, variables);
    const resultText = JSON.stringify(result, null, 2);
    display = display.replace(
      match[0],
      `**Workflow executed: ${workflowId}**\n\`\`\`json\n${resultText}\n\`\`\``,
    );
    results.push(
      `Workflow "${workflowId}" result:\n\`\`\`json\n${resultText}\n\`\`\``,
    );
    toolsUsed.push("run_skill_workflow");
  }
  return {
    display,
    followUp: results.length
      ? `Tool execution results:\n\n${
        results.join("\n\n")
      }\n\nContinue from these results. Call another workflow only if required, otherwise give the final answer.`
      : undefined,
    toolsUsed,
  };
}

export function ChatPanel({
  isDark,
  directoryBase,
  workspaceBase,
  secretFolder,
  settings,
  onSettingsChange,
  activeFile,
  draftRequest,
  onDraftHandled,
  speechToggleRequest,
  onSpeechToggleHandled,
  externalAttachments,
  pluginCommands = [],
  onOpenSettings,
  onOpenFile,
  onOpenWorkflow,
}: {
  isDark: boolean;
  directoryBase: string;
  workspaceBase: string;
  settings: ChatSettings;
  onSettingsChange: (settings: ChatSettings) => void;
  activeFile: { path: string; content: string; file?: FileRef } | null;
  draftRequest?: ChatDraftRequest;
  secretFolder: string;
  onDraftHandled?: (id: number) => void;
  speechToggleRequest?: number | null;
  onSpeechToggleHandled?: (id: number) => void;
  externalAttachments?: {
    id: number;
    files: Array<{ path: string; content: string; rag?: boolean }>;
  };
  pluginCommands?: PluginSlashCommand[];
  onOpenSettings: () => void;
  onOpenFile: (file: FileRef) => void;
  onOpenWorkflow: (file: FileRef) => void;
}) {
  const [sessions, setSessions] = useState<ChatSession[]>(() => [newSession()]);
  const [loadedHistoryScope, setLoadedHistoryScope] = useState<string | null>(
    null,
  );
  const [sessionsLocked, setSessionsLocked] = useState(false);
  const [saveNoteState, setSaveNoteState] = useState<
    "idle" | "saving" | "saved"
  >("idle");
  const savedNotePathsRef = useRef(new Map<string, string>());
  const { t, language } = useI18n();
  const forkDraft = useRef<{ session: string; files: AttachedFile[]; missing: boolean; legacyCommand: boolean } | null>(null);
  const forkCommand = useRef<{ session: string; command: NonNullable<ChatMessage["slashCommand"]>; filePath?: string } | null>(null);
  const [activeID, setActiveID] = useState("");
  const [liveTarget, setLiveTarget] = useState<{ workspace: string; sessionID: string } | null>(null);
  const [input, setInput] = useState("");
  const [promptHistory, setPromptHistory] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [ragWarning, setRagWarning] = useState("");
  useEffect(() => onRAGSearchWarning(event => {
    if (event.name === settings.selectedRagSetting) setRagWarning(chatRagWarnings(event.warnings).join(" "));
  }), [settings.selectedRagSetting]);
  const [voiceMode, setVoiceMode] = useState(false);
  const voiceModeRef = useRef(false);
  const [pending, setPending] = useState<PendingFileAction | null>(null);
  const [pendingCurrentContent, setPendingCurrentContent] = useState<
    string | null
  >(null);
  const [pendingPreviewError, setPendingPreviewError] = useState("");
  const [pendingDiffMode, setPendingDiffMode] = useState<"unified" | "split">(
    "split",
  );
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const [filePickerOpen, setFilePickerOpen] = useState(false);
  const [filePaths, setFilePaths] = useState<string[]>([]);
  const [fileQuery, setFileQuery] = useState("");
  const [fileLoading, setFileLoading] = useState(false);
  const [toolMenuOpen, setToolMenuOpen] = useState(false);
  const [skillFilter, setSkillFilter] = useState("");
  const matchesSkillFilter = (...parts: string[]) => parts.join(" ").toLowerCase().includes(skillFilter.toLowerCase().trim());
  const [skillMenuOpen, setSkillMenuOpen] = useState(false);
  const [skills, setSkills] = useState<WorkspaceSkill[]>([]);
  const [okfBundles, setOkfBundles] = useState<OkfBundle[]>([]);
  const [codexModels, setCodexModels] = useState<
    Array<{ id: string; displayName: string }>
  >([]);

  useEffect(() => {
    if (settings.provider !== "cli" || settings.cliType !== "codex") return;
    let cancelled = false;
    void listCLIModels("codex", settings.cliPaths.codex).then((models) => {
      if (!cancelled) setCodexModels(models);
    }).catch(() => {
      if (!cancelled) setCodexModels([]);
    });
    return () => {
      cancelled = true;
    };
  }, [settings.provider, settings.cliType, settings.cliPaths.codex]);

  useEffect(() => {
    let cancelled = false;
    setPendingPreviewError("");
    setPendingCurrentContent(null);
    if (!pending || pending.kind !== "write") return;
    const path = fileRefFromBackendPath(pending.path).path;
    void readWorkspaceFile(path).then((file) => {
      if (!cancelled) setPendingCurrentContent(file?.content ?? "");
    }).catch((caught) => {
      if (!cancelled) {
        setPendingPreviewError(
          caught instanceof Error ? caught.message : String(caught),
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pending]);

  const pendingProposedContent = useMemo(
    () =>
      pending?.kind === "write" && pendingCurrentContent !== null
        ? proposedPendingFileContent(pendingCurrentContent, pending)
        : null,
    [pending, pendingCurrentContent],
  );
  const pendingDiffLines = useMemo(
    () =>
      pendingCurrentContent !== null && pendingProposedContent !== null
        ? computeWorkflowLineDiff(
          pendingCurrentContent,
          pendingProposedContent,
        )
        : [],
    [pendingCurrentContent, pendingProposedContent],
  );

  useEffect(() => {
    if (settings.webSearchEnabled && !supportsNativeWebSearch(settings)) {
      onSettingsChange({ ...settings, webSearchEnabled: false });
    }
  }, [
    settings.provider,
    settings.endpoint,
    settings.model,
    settings.webSearchEnabled,
    onSettingsChange,
  ]);
  const searchChoices = savedSearchProviders(settings);
  const externalSearch = settings.externalSearch && supportsChatFunctions(settings) &&
    searchKey(settings, settings.externalSearch) ? settings.externalSearch : "";
  const [forkAttachmentDraft, setForkAttachmentDraft] = useState(false);
  const [dismissedAutomaticPath, setDismissedAutomaticPath] = useState<
    string | null
  >(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const activeRunControllerRef = useRef<AbortController | null>(null);
  const activeRunFileRef = useRef<{ path: string; content: string } | null>(
    null,
  );
  const streamRef = useRef<
    { streamId: string; sessionId: string; messageId: string; separateText?: boolean } | null
  >(null);
  const streamQueueRef = useRef<ChatStreamEvent[]>([]);
  const flushStreamRef = useRef<() => void>(() => {});
  const streamTimerRef = useRef<number | null>(null);
  const skillMenuRef = useRef<HTMLDivElement | null>(null);
  const toolMenuRef = useRef<HTMLDivElement | null>(null);
  const filePickerRef = useRef<HTMLDivElement | null>(null);
  const filePickerButtonRef = useRef<HTMLButtonElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const historyIndexRef = useRef<number | null>(null);
  const historyDraftRef = useRef("");

  useEffect(() => {
    setPromptHistory(loadPromptHistory(workspaceBase));
    historyIndexRef.current = null;
    historyDraftRef.current = "";
  }, [workspaceBase]);

  const rememberPrompt = useCallback((prompt: string) => {
    setPromptHistory((previous) => {
      const next = appendPromptHistory(previous, prompt);
      savePromptHistory(workspaceBase, next);
      return next;
    });
  }, [workspaceBase]);

  const recallPrompt = useCallback(
    (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      const target = event.currentTarget;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return false;
      }
      if (target.selectionStart !== target.selectionEnd) return false;
      const caret = target.selectionStart;
      let next: string | null = null;
      if (
        event.key === "ArrowUp" && promptHistory.length > 0 &&
        isCaretOnFirstLine(input, caret)
      ) {
        if (historyIndexRef.current === null) historyDraftRef.current = input;
        const index = historyIndexRef.current === null
          ? promptHistory.length - 1
          : Math.max(0, historyIndexRef.current - 1);
        historyIndexRef.current = index;
        next = promptHistory[index];
      } else if (
        event.key === "ArrowDown" && historyIndexRef.current !== null &&
        isCaretOnLastLine(input, caret)
      ) {
        const index = historyIndexRef.current + 1;
        const beyondHistory = index >= promptHistory.length;
        historyIndexRef.current = beyondHistory ? null : index;
        next = beyondHistory ? historyDraftRef.current : promptHistory[index];
      }
      if (next === null) return false;
      event.preventDefault();
      setInput(next);
      const caretEnd = next.length;
      // Wait for the controlled value to land before moving the caret.
      requestAnimationFrame(() =>
        composerRef.current?.setSelectionRange(caretEnd, caretEnd)
      );
      return true;
    },
    [input, promptHistory],
  );

  const handledDraftId = useRef(0);
  useEffect(() => {
    if (!draftRequest?.text || handledDraftId.current === draftRequest.id) return;
    handledDraftId.current = draftRequest.id;
    setInput(current => current ? current + "\n\n" + draftRequest.text : draftRequest.text);
    onDraftHandled?.(draftRequest.id);
    requestAnimationFrame(() => {
      const composer = composerRef.current;
      composer?.focus();
      composer?.setSelectionRange(composer.value.length, composer.value.length);
    });
  }, [draftRequest, onDraftHandled]);

  const activeSession = sessions.find((session) => session.id === activeID) ??
    sessions[0];
  const messages = activeSession?.messages ?? [];
  const googleSearchHistory = activeSession?.googleSearchHistory || hasGoogleSearchHistory(messages);
  const omitAntigravityHistory = settings.provider === "cli" && settings.cliType === "antigravity" &&
    messages.length > 0 && settings.chatHistoryLimit !== 0 && googleSearchHistory;
  const historyLimit = omitAntigravityHistory ? 0 : settings.chatHistoryLimit;
  const priorMessages = historyLimit == null ? messages : messages.slice(Math.max(0, messages.length - historyLimit));
  const lastActiveAttachment = activeFile && priorMessages.findLast(message =>
    message.attachedFiles?.some(file => file.path === activeFile.path)
  )?.attachedFiles?.find(file => file.path === activeFile.path);
  const workspacePdfReference = activeFile?.file?.scope === "workspace" && /\.pdf$/i.test(activeFile.file.path) && !activeFile.content;
  const activeFileRetained = !workspacePdfReference && !!activeFile && lastActiveAttachment?.content === activeFile.content;
  const saveAsNote = useCallback(async () => {
    if (!activeSession || messages.length === 0 || saveNoteState !== "idle") {
      return;
    }
    setSaveNoteState("saving");
    try {
      const now = new Date();
      const pad = (value: number) => String(value).padStart(2, "0");
      const dateTime = `${now.getFullYear()}${pad(now.getMonth() + 1)}${
        pad(now.getDate())
      }-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const safeTitle =
        activeSession.title.replace(/[\\/:*?"<>|#^[\]\r\n]+/g, " ").replace(
          /\s+/g,
          " ",
        ).trim().slice(0, 80) || "Chat";
      const folder = settings.manualChatSaveFolder.trim().replace(
        /^\/+|\/+$/g,
        "",
      );
      const newPath = `${
        folder ? `${folder}/` : ""
      }${dateTime}_${safeTitle}.md`;
      const path = savedNotePathsRef.current.get(activeSession.id) ?? newPath;
      const content = messages.map((message) =>
        `## ${
          message.role === "user" ? "You" : (message.model || "Assistant")
        }\n\n${message.content.trim()}`
      ).join("\n\n");
      await writeWorkspaceFile(path, content);
      refreshWorkspaceTree([path]);
      savedNotePathsRef.current.set(activeSession.id, path);
      setSaveNoteState("saved");
      window.setTimeout(() => setSaveNoteState("idle"), 3000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setSaveNoteState("idle");
    }
  }, [activeSession, messages, saveNoteState, settings.manualChatSaveFolder]);
  const activeSkillPaths = activeSession?.activeSkillPaths ?? [];
  const dismissedContextSkillPaths =
    activeSession?.dismissedContextSkillPaths ?? [];
  const activeOkfBundleIds = activeSession?.activeOkfBundleIds ?? [];
  const activeOkfBundleIdsRef = useRef(activeOkfBundleIds);
  const setActiveSkillPaths = useCallback(
    (update: string[] | ((paths: string[]) => string[])) => {
      if (!activeSession) return;
      setSessions((current) =>
        current.map((session) => {
          if (session.id !== activeSession.id) return session;
          const paths = typeof update === "function" ? update(session.activeSkillPaths) : update;
          return {
            ...session,
            activeSkillPaths: paths,
            // A manual selection also clears an older chat's dismissal for Decisions.
            dismissedContextSkillPaths: session.dismissedContextSkillPaths.filter(path => !paths.includes(path)),
            updatedAt: Date.now(),
          };
        })
      );
    },
    [activeSession?.id],
  );
  const setActiveOkfBundleIds = useCallback(
    (update: string[] | ((ids: string[]) => string[])) => {
      if (!activeSession) return;
      setSessions((current) =>
        current.map((session) =>
          session.id !== activeSession.id ? session : {
            ...session,
            activeOkfBundleIds: typeof update === "function"
              ? update(session.activeOkfBundleIds ?? [])
              : update,
            updatedAt: Date.now(),
          }
        )
      );
    },
    [activeSession?.id],
  );
  const setActiveMcpServerNames = useCallback(
    (
      update: string[] | null | ((names: string[] | null) => string[] | null),
    ) => {
      if (!activeSession) return;
      setSessions((current) =>
        current.map((session) =>
          session.id !== activeSession.id ? session : {
            ...session,
            activeMcpServerNames: typeof update === "function"
              ? update(session.activeMcpServerNames ?? null)
              : update,
            updatedAt: Date.now(),
          }
        )
      );
    },
    [activeSession?.id],
  );
  const draftWithDashboardSkill = useCallback((draft: string) => {
    const skillPath = `${builtinFolderPath("dashboard")}/SKILL.md`;
    setActiveSkillPaths((paths) =>
      paths.includes(skillPath) ? paths : [...paths, skillPath]
    );
    setInput(draft);
    queueMicrotask(() => composerRef.current?.focus());
  }, [setActiveSkillPaths]);
  const currentNote = activeFile?.file?.scope === "workspace" && isOntologyCandidate(activeFile.file.path, secretFolder)
    ? { path: activeFile.file.path } : undefined;
  const { chat: ontology, clear: clearOntologies, dialog: ontologyDialog } = useOntologyChat(
    { base: workspaceBase, secretFolder }, activeSession?.id ?? "", currentNote,
    note => {
      const skillPath = `${builtinFolderPath("ontology")}/SKILL.md`;
      setActiveSkillPaths(paths => paths.includes(skillPath) ? paths : [...paths, skillPath]);
      const fromEditor = note && note.path === currentNote?.path ? activeFile : null;
      const source = note ? [note.path, fromEditor?.content || note.content] : [];
      if (fromEditor) setDismissedAutomaticPath(fromEditor.path);
      setInput(previous => [previous, t("ontology.prompt"), ...source].filter(Boolean).join("\n\n"));
      requestAnimationFrame(() => composerRef.current?.focus());
    },
    file => onOpenFile(fileRef("workspace", file.path)),
  );
  useEffect(() => {
    const request = draftRequest?.ontology;
    if (!request || handledDraftId.current === draftRequest.id || loadedHistoryScope !== workspaceBase) return;
    handledDraftId.current = draftRequest.id;
    onDraftHandled?.(draftRequest.id);
    if (request.workspace === workspaceBase) void ontology.inspect({ path: request.path }, request.action);
  }, [draftRequest, loadedHistoryScope, workspaceBase, ontology, onDraftHandled]);
  const askDesktopHelp = useCallback(() => {
    const builtin = getBuiltinOkfBundle();
    setActiveOkfBundleIds((ids) =>
      ids.includes(builtin.id) ? ids : [...ids, builtin.id]
    );
    setInput("How do I use kiokuflow-desktop?");
    queueMicrotask(() => composerRef.current?.focus());
  }, [setActiveOkfBundleIds]);
  const refreshOkfBundles = useCallback(async () => {
    const builtin = getBuiltinOkfBundle();
    if (!workspaceBase) {
      setOkfBundles([builtin]);
      return;
    }
    try {
      const discovered = await discoverOkfBundles(
        settings.okfRoot || "Knowledge",
      );
      const otherBundles = discovered.filter((bundle) =>
        !/^gemihub(?:\s+(?:desktop\s+)?(?:okf|help))?$/i.test(
          bundle.name.trim(),
        )
      );
      setOkfBundles([builtin, ...otherBundles]);
    } catch {
      setOkfBundles([builtin]);
    }
  }, [workspaceBase, settings.okfRoot]);
  const configuredProviders = configuredChatProviders(settings);
  const openAIReasoningAvailable = usesOfficialOpenAIResponses(settings);
  const geminiReasoningAvailable =
    (settings.provider === "gemini" || settings.provider === "vertex") &&
    /gemini-3/i.test(settings.model) && !/image|gemma-4/i.test(settings.model);
  const geminiReasoningOptions: GeminiReasoningEffort[] =
    /(?:3|3\.1)-pro|3\.8-flash/i.test(settings.model)
      ? ["default", "none", "low", "medium", "high"]
      : ["default", "none", "minimal", "low", "medium", "high"];
  const activeSkills = useMemo(
    () =>
      skills.filter((skill) => activeSkillPaths.includes(skill.skillFilePath)),
    [activeSkillPaths, skills],
  );
  const activeMcpServers = useMemo(() => {
    const selectedNames = activeSession?.activeMcpServerNames;
    if (
      settings.provider === "cli" || /(?:image|imagen)/i.test(settings.model)
    ) {
      return [];
    }
    return settings.mcpServers.filter((server) =>
      server.enabled && server.verified &&
      (selectedNames == null || selectedNames.includes(server.name))
    );
  }, [
    activeSession?.activeMcpServerNames,
    settings.mcpServers,
    settings.model,
    settings.provider,
  ]);
  const skillWorkflows = useMemo(() => collectSkillWorkflows(activeSkills), [
    activeSkills,
  ]);
  const skillWorkflowsRef = useRef(skillWorkflows);
  const filteredPaths = useMemo(() => {
    const query = fileQuery.trim().toLowerCase();
    return filePaths.filter((path) =>
      !query || path.toLowerCase().includes(query)
    ).slice(0, 100);
  }, [filePaths, fileQuery]);
  const slashMatches = useMemo(() => {
    const match = input.match(/^\/([^\s]*)$/);
    if (!match) return [];
    const query = match[1].toLowerCase();
    return [...settings.slashCommands, ...pluginCommands].filter((command) =>
      command.name.toLowerCase().startsWith(query)
    ).slice(0, 8);
  }, [input, pluginCommands, settings.slashCommands]);
  const mentionMatches = useMemo(() => {
    const match = input.match(/(?:^|\s)@(?:"([^"]*)|([^\s]*))$/);
    if (!match) return [];
    const query = (match[1] || match[2] || "").toLowerCase();
    return filePaths.filter((path) => path.toLowerCase().includes(query)).slice(
      0,
      8,
    );
  }, [filePaths, input]);
  const skillSlashMatches = useMemo(() => {
    const match = input.match(/^\/([^\s]*)$/);
    if (!match) return [];
    const query = match[1].toLowerCase();
    return skills.filter((skill) =>
      (skill.folderPath.split("/").pop() || "").toLowerCase().startsWith(query)
    ).slice(0, 8);
  }, [input, skills]);

  useEffect(() => {
    if (
      sessions.length > 0 &&
      !sessions.some((session) => session.id === activeID)
    ) setActiveID(sessions[0].id);
  }, [activeID, sessions]);

  useEffect(() => {
    void refreshOkfBundles();
  }, [refreshOkfBundles]);
  useEffect(() => {
    const refresh = () => void refreshOkfBundles();
    window.addEventListener("llm-hub:file-tree-refresh", refresh);
    return () =>
      window.removeEventListener("llm-hub:file-tree-refresh", refresh);
  }, [refreshOkfBundles]);

  useEffect(() => {
    if (!skillMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!skillMenuRef.current?.contains(event.target as Node)) {
        setSkillMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSkillMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [skillMenuOpen]);

  useEffect(() => {
    if (!toolMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!toolMenuRef.current?.contains(event.target as Node)) {
        setToolMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setToolMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [toolMenuOpen]);

  useEffect(() => {
    if (!filePickerOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !filePickerRef.current?.contains(target) &&
        !filePickerButtonRef.current?.contains(target)
      ) {
        setFilePickerOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFilePickerOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [filePickerOpen]);

  useEffect(() => {
    let cancelled = false;
    const scope = workspaceBase || "__session__";
    setLoadedHistoryScope(null);
    void loadStoredSessions().then((stored) => {
      if (!cancelled) {
        const initial = sessionsForAppStart(scope, stored);
        setSessions(initial.sessions);
        setActiveID(initial.activeSessionId);
        setSessionsLocked(false);
        setLoadedHistoryScope(scope);
      }
    }).catch((caught) => {
      if (!cancelled) {
        setSessionsLocked(true);
        setError(caught instanceof Error ? caught.message : String(caught));
        setLoadedHistoryScope(scope);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceBase]);

  useEffect(() => {
    const scope = workspaceBase || "__session__";
    if (loadedHistoryScope !== scope || sessionsLocked) return;
    const retainedSessions = settings.maxSavedChatHistories > 0
      ? [...sessions].sort((a, b) => b.updatedAt - a.updatedAt).slice(
        0,
        settings.maxSavedChatHistories,
      )
      : sessions;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      // Serialize after the debounce so streamed updates do not re-encode history.
      const serialized = JSON.stringify({
        activeSessionId: activeID,
        // The history limit can omit an older conversation that is still open.
        lastSelectedSkillPaths: sessions.find(session => session.id === activeID)?.activeSkillPaths,
        sessions: retainedSessions.map((session) => ({
          ...session,
          messages: session.messages.slice(-100).map(messageForStorage),
        })),
      });
      if (historyEncryptionPreferences().chat) {
        void encryptHistoryPayload(serialized, "chat-history").then(
          (encrypted) => {
            if (!cancelled) {
              return writeWorkspaceStateFile(
                CHAT_HISTORY_STATE_FILE,
                encrypted,
              );
            }
          },
        ).catch((caught) =>
          setError(caught instanceof Error ? caught.message : String(caught))
        );
      } else {void writeWorkspaceStateFile(CHAT_HISTORY_STATE_FILE, serialized)
          .catch((caught) =>
            setError(caught instanceof Error ? caught.message : String(caught))
          );}
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeID,
    loadedHistoryScope,
    workspaceBase,
    sessions,
    sessionsLocked,
    settings.maxSavedChatHistories,
  ]);

  useEffect(() => {
    const changed = () => setSessions((current) => [...current]);
    const unlocked = () => {
      void loadStoredSessions().then((stored) => {
        const scope = workspaceBase || "__session__";
        const initial = sessionsForAppStart(scope, stored);
        setSessions(initial.sessions);
        setActiveID(initial.activeSessionId);
        setSessionsLocked(false);
        setError("");
        setRagWarning("");
      });
    };
    window.addEventListener("llm-hub:history-encryption-changed", changed);
    window.addEventListener("llm-hub:history-encryption-unlocked", unlocked);
    return () => {
      window.removeEventListener("llm-hub:history-encryption-changed", changed);
      window.removeEventListener(
        "llm-hub:history-encryption-unlocked",
        unlocked,
      );
    };
  }, [workspaceBase]);

  useEffect(() => {
    setPending(null);
    setError("");
    setRagWarning("");
    const draft = forkDraft.current;
    forkDraft.current = null;
    setForkAttachmentDraft(!!draft && draft.session === activeSession?.id);
    setDismissedAutomaticPath(null);
    if (draft && draft.session === activeSession?.id) {
      setAttachedFiles(draft.files);
      const notices = [
        draft.missing && t("chat.forkLegacy"),
        draft.legacyCommand && t("chat.forkLegacyCommand"),
      ].filter(Boolean);
      setError(notices.join(" "));
    } else {
      setAttachedFiles((current) => current.filter((file) => file.automatic));
    }
  }, [activeSession?.id]);

  // The ontology tools read complete rules locally. Keep an open definition
  // out of automatic attachments, while honoring explicit file attachments.
  const activeOntology = !!currentNote && (
    ontology.files.some(file => file.path === currentNote.path) ||
    activeOkfBundleIds.some(id => okfOntologyPath(settings.okfRoot || "Knowledge", id) === currentNote.path)
  );
  useEffect(() => {
    setAttachedFiles((current) => {
      const withoutAutomatic = current.filter((file) => !file.automatic);
      if (
        !activeFile || activeOntology || forkAttachmentDraft || activeFileRetained || activeFile.path === dismissedAutomaticPath ||
        withoutAutomatic.some((file) => file.path === activeFile.path)
      ) return withoutAutomatic;
      return [...withoutAutomatic, { ...activeFile, automatic: true, workspacePdfReference }];
    });
  }, [activeFile, activeOntology, workspacePdfReference, activeFileRetained, forkAttachmentDraft, dismissedAutomaticPath, activeSession?.id, loading]);

  useEffect(() => {
    const scope = workspaceBase || "__session__";
    if (
      loadedHistoryScope !== scope || sessionsLocked ||
      !externalAttachments?.id || !externalAttachments.files.length
    ) return;
    setAttachedFiles((current) => {
      const retained = externalAttachments.files.some((file) => file.rag)
        ? current.filter((file) => !file.rag)
        : current;
      const paths = new Set(retained.map((file) => file.path));
      return [
        ...retained,
        ...externalAttachments.files.filter((file) => !paths.has(file.path)),
      ];
    });
  }, [
    externalAttachments?.id,
    loadedHistoryScope,
    sessionsLocked,
    workspaceBase,
  ]);

  useEffect(() => {
    let cancelled = false;
    const refresh = () =>
      void discoverWorkspaceSkills().then((found) => {
        if (!cancelled) setSkills(found);
      }).catch(() => {
        if (!cancelled) setSkills([]);
      });
    refresh();
    window.addEventListener("llm-hub:file-tree-refresh", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("llm-hub:file-tree-refresh", refresh);
    };
  }, [workspaceBase]);

  const runSkillWorkflow = useCallback(
    async (
      workflowId: string,
      rawVariables: unknown,
    ): Promise<Record<string, unknown>> => {
      const currentWorkflows = skillWorkflowsRef.current;
      const entry = currentWorkflows.get(workflowId);
      if (!entry) {
        return {
          error: `Unknown workflow ID: ${workflowId}. Available: ${
            [...currentWorkflows.keys()].join(", ")
          }`,
        };
      }
      try {
        const file = await readWorkspaceFile(entry.workflowPath);
        if (!file) {
          throw new Error(`Workflow file not found: ${entry.workflowPath}`);
        }
        const workflow = parseWorkflowFile(file.content, entry.workflowPath);
        let parsedVariables: Record<string, unknown> = {};
        if (typeof rawVariables === "string" && rawVariables.trim()) {
          parsedVariables = JSON.parse(rawVariables) as Record<string, unknown>;
        } else if (
          rawVariables && typeof rawVariables === "object" &&
          !Array.isArray(rawVariables)
        ) parsedVariables = rawVariables as Record<string, unknown>;
        const initial = new Map<string, string | number>();
        for (const [key, value] of Object.entries(parsedVariables)) {
          initial.set(
            key,
            typeof value === "number"
              ? value
              : typeof value === "string"
              ? value
              : JSON.stringify(value),
          );
        }
        const run = await executeWorkflow(workflow, entry.workflowPath, {
          chatSettings: settings,
          activeFile: activeRunFileRef.current,
          openFile: onOpenFile,
          interactionMode: "panel",
          signal: activeRunControllerRef.current?.signal,
          loadWorkflow: async (path) => {
            const nested = await readWorkspaceFile(path);
            if (!nested) throw new Error(`Workflow file not found: ${path}`);
            return parseWorkflowFile(nested.content, path);
          },
        }, initial);
        await appendWorkflowHistory(run, workspaceBase);
        if (run.status !== "completed") {
          return {
            error: `Workflow execution failed: ${
              run.error || run.status
            }. Do not retry automatically; report the error to the user.`,
            workflowId,
            workflowPath: entry.workflowPath,
          };
        }
        const variables = Object.fromEntries(
          Object.entries(run.variables).filter(([key]) =>
            !key.startsWith("__")
          ),
        );
        const logs = run.logs.filter((log) => log.status !== "info").map((
          log,
        ) => ({
          node: log.nodeType,
          status: log.status,
          message: log.message,
        }));
        return { success: true, workflowId, variables, logs };
      } catch (caught) {
        return {
          error: `Workflow execution failed: ${
            caught instanceof Error ? caught.message : String(caught)
          }. Do not retry automatically; report the error to the user.`,
          workflowId,
          workflowPath: entry.workflowPath,
        };
      }
    },
    [directoryBase, onOpenFile, workspaceBase, settings],
  );

  useEffect(() =>
    onChatToolRequest((request) => {
      if (
        !request.streamId || request.streamId !== streamRef.current?.streamId
      ) return;
      if (request.name === "get_workflow_spec") {
        const models = configuredModelOptions(settings).map((option) =>
          option.label
        );
        void resolveChatTool(request.requestId, {
          result: getWorkflowNodeSpec(request.arguments.nodeTypes, {
            models,
            ragSettings: Object.keys(settings.ragSettings),
            mcpServers: settings.mcpServers.filter((server) => server.enabled)
              .map((server) => server.name),
          }),
        });
        return;
      }
      if (request.name === "read_okf_document") {
        const bundleId = typeof request.arguments.bundleId === "string"
          ? request.arguments.bundleId
          : "";
        const path = typeof request.arguments.path === "string"
          ? request.arguments.path
          : "";
        void fetchOkfDocument(
          settings.okfRoot || "Knowledge",
          bundleId,
          path,
          activeOkfBundleIdsRef.current,
        ).then((doc) => {
          if (!doc) {
            return resolveChatTool(
              request.requestId,
              undefined,
              `Document not found or bundle not active: bundleId=${bundleId} path=${path}`,
            );
          }
          return resolveChatTool(request.requestId, doc);
        }).catch((caught) =>
          resolveChatTool(
            request.requestId,
            undefined,
            caught instanceof Error ? caught.message : String(caught),
          )
        );
        return;
      }
      if (request.name !== "run_skill_workflow") return;
      const workflowId = typeof request.arguments.workflowId === "string"
        ? request.arguments.workflowId
        : "";
      void runSkillWorkflow(workflowId, request.arguments.variables).then(
        (result) => {
          if (result.error && typeof result.workflowPath === "string") {
            const target = streamRef.current;
            if (target) {
              setSessions((current) =>
                current.map((session) =>
                  session.id !== target.sessionId ? session : {
                    ...session,
                    messages: session.messages.map((message) =>
                      message.id === target.messageId
                        ? {
                          ...message,
                          failedWorkflowPath: result.workflowPath as string,
                        }
                        : message
                    ),
                  }
                )
              );
            }
          }
          return resolveChatTool(request.requestId, result);
        },
      );
    }), [runSkillWorkflow, settings]);

  useEffect(() =>
    onChatFunctionLimitRequest((request) => {
      if (
        !request.streamId || request.streamId !== streamRef.current?.streamId
      ) {
        void resolveChatFunctionLimit(request.requestId, 0);
        return;
      }
      const input = window.prompt(
        `Tool calls are running low (${request.used}/${request.currentLimit} used, ${request.remaining} remaining).\nAdd more tool calls for this response?`,
        String(request.extensionAmount),
      );
      const extension = input === null ? 0 : Number.parseInt(input, 10);
      void resolveChatFunctionLimit(
        request.requestId,
        Number.isFinite(extension) && extension > 0 ? extension : 0,
      );
    }), []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const flush = () => {
      if (streamTimerRef.current !== null) window.clearTimeout(streamTimerRef.current);
      streamTimerRef.current = null;
      const events = streamQueueRef.current.splice(0);
      const target = streamRef.current;
      if (!target || events.length === 0) return;
      setSessions((current) =>
        current.map((session) =>
          session.id !== target.sessionId ? session : {
            ...session,
            messages: session.messages.map((message) => {
              if (message.id !== target.messageId) return message;
              return events.reduce((next, event) => {
                if (event.type === "text" && event.delta) {
                  return { ...next, content: next.content + event.delta };
                }
                if (event.type === "thinking" && event.delta) {
                  return {
                    ...next,
                    thinking: (next.thinking ?? "") + event.delta,
                  };
                }
                if (event.type === "tool" && event.tool) {
                  return {
                    ...next,
                    toolsUsed: next.toolsUsed?.includes(event.tool)
                      ? next.toolsUsed
                      : [...(next.toolsUsed ?? []), event.tool],
                    toolDetails: withToolDetail(
                      next.toolDetails,
                      event.tool,
                      event.detail,
                    ),
                  };
                }
                if (event.type === "usage" && event.usage) {
                  return { ...next, usage: event.usage };
                }
                return next;
              }, message);
            }),
            updatedAt: Date.now(),
          }
        )
      );
    };
    flushStreamRef.current = flush;
    const unsubscribe = onChatStream((event) => {
      const target = streamRef.current;
      if (!target || target.streamId !== event.streamId) return;
      if (target.separateText && event.type === "text" && event.delta) {
        target.separateText = false;
        streamQueueRef.current.push({ ...event, delta: "\n\n" + event.delta });
      } else {
        streamQueueRef.current.push(event);
      }
      if (streamTimerRef.current === null) {
        streamTimerRef.current = window.setTimeout(flush, 40);
      }
    });
    return () => {
      unsubscribe();
      if (streamTimerRef.current !== null) {
        window.clearTimeout(streamTimerRef.current);
      }
    };
  }, []);

  const updateSession = (
    id: string,
    update: (session: ChatSession) => ChatSession,
  ) => {
    setSessions((current) =>
      current.map((session) => session.id === id ? update(session) : session)
    );
  };

  const createChat = () => {
    clearOntologies();
    const next = openNewChat({ sessions, activeSessionId: activeID });
    setSessions(next.sessions);
    setActiveID(next.activeSessionId);
  };

  const forkFromMessage = (index: number) => {
    const message = messages[index];
    if (!activeSession || loading || liveOpen || message.role !== "user") return;
    const prefix = messages.slice(0, index);
    const fork = {
      ...newSession(prefix),
      title: titleFrom(message.content),
      // Grounding can only come from a Gemini or Vertex reply the fork keeps.
      googleSearchHistory: googleSearchHistory && prefix.some(item =>
        item.role === "assistant" && (item.provider === "gemini" || item.provider === "vertex")),
      activeSkillPaths: message.commandSkillPaths ?? activeSkillPaths, dismissedContextSkillPaths, activeOkfBundleIds,
      activeMcpServerNames: activeSession.activeMcpServerNames,
    };
    const summaries = message.attachedFiles ?? [];
    forkDraft.current = {
      session: fork.id,
      files: summaries.flatMap(file => typeof file.content === "string"
        ? [{ path: file.path, content: file.content, rag: file.rag, workspacePdfReference: file.workspacePdfReference }] : []),
      legacyCommand: message.draftContent === undefined,
      missing: summaries.some(file => file.content === undefined),
    };
    setSessions(current => [fork, ...current]);
    setActiveID(fork.id);
    forkCommand.current = message.slashCommand ? { session: fork.id, command: message.slashCommand, filePath: message.commandFilePath } : null;
    setInput(message.draftContent ?? message.content);
    historyIndexRef.current = null;
    composerRef.current?.focus();
  };

  const deleteChat = () => {
    if (!activeSession) return;
    const remaining = sessions.filter((session) =>
      session.id !== activeSession.id
    );
    if (remaining.length > 0) {
      setSessions(remaining);
      setActiveID(remaining[0].id);
    } else {
      const created = newSession([], activeSkillPaths);
      setSessions([created]);
      setActiveID(created.id);
    }
  };

  const openFilePicker = async () => {
    setFilePickerOpen(true);
    if (filePaths.length > 0 || fileLoading) return;
    setFileLoading(true);
    try {
      const entries = await listWorkspaceFiles();
      setFilePaths(
        entries.filter((entry) => !entry.binary && entry.size <= 1024 * 1024)
          .map((entry) => entry.path),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setFileLoading(false);
    }
  };
  useEffect(() => {
    if (
      !/(?:^|\s)@(?:"[^"]*|[^\s]*)$/.test(input) || filePaths.length > 0 ||
      fileLoading
    ) return;
    void listWorkspaceFiles().then((entries) =>
      setFilePaths(
        entries.filter((entry) => !entry.binary && entry.size <= 1024 * 1024)
          .map((entry) => entry.path),
      )
    ).catch(() => undefined);
  }, [fileLoading, filePaths.length, input]);

  const attachFile = async (path: string) => {
    if (attachedFiles.some((file) => file.path === path)) {
      setFilePickerOpen(false);
      return;
    }
    try {
      const file = await readWorkspaceFile(path);
      if (file) {
        setAttachedFiles((
          current,
        ) => [...current, { path, content: file.content }]);
      }
      setFilePickerOpen(false);
      setFileQuery("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const send = async (override?: string) => {
    const text = (override ?? input).trim() || (attachedFiles.some(file => !file.automatic)
      ? (language === "ja" ? "添付ファイルを確認してください。" : "Review the attached files.") : "");
    if (!text || loading || !activeSession) return;
    speech.stop();
    // Only what the user typed belongs in recall; continuation prompts the panel
    // sends itself (after applying a file action) would just be noise.
    if (override === undefined) {
      rememberPrompt(text);
      historyIndexRef.current = null;
      historyDraftRef.current = "";
    }
    const skillInvocation = text.match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/);
    const restoredCommand = forkCommand.current?.session === activeSession.id &&
      forkCommand.current.command.name.toLowerCase() === skillInvocation?.[1]?.toLowerCase()
      ? forkCommand.current.command : undefined;
    const invokedPluginCommand = !restoredCommand && skillInvocation
      ? pluginCommands.find((command) =>
        command.name.toLowerCase() === skillInvocation[1].toLowerCase()
      )
      : undefined;
    if (invokedPluginCommand) {
      setLoading(true);
      setError("");
      setRagWarning("");
      setInput("");
      try {
        const output = await invokedPluginCommand.execute(
          skillInvocation?.[2]?.trim() || "",
        );
        const now = Date.now();
        updateSession(activeSession.id, (session) => ({
          ...session,
          messages: [...session.messages, { role: "user", content: text }, {
            role: "assistant",
            content: String(output),
            toolsUsed: [`plugin:${invokedPluginCommand.pluginId}`],
          }],
          title: session.messages.length ? session.title : titleFrom(text),
          updatedAt: now,
        }));
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        setLoading(false);
      }
      return;
    }
    if (!configuredProviders.includes(settings.provider)) {
      setError(
        "Configure and verify an AI provider in Settings before sending.",
      );
      return;
    }
    const invokedSkill = !restoredCommand && skillInvocation
      ? skills.find((skill) =>
        (skill.folderPath.split("/").pop() || "").toLowerCase() ===
          skillInvocation[1].toLowerCase()
      )
      : undefined;
    const invokedCommand = !invokedSkill && skillInvocation
      ? restoredCommand ?? settings.slashCommands.find((command) =>
        command.name.toLowerCase() === skillInvocation[1].toLowerCase()
      )
      : undefined;
    const skillMetadataAtSend = invokedSkill
      ? [
        ...activeSkills.filter((skill) =>
          skill.skillFilePath !== invokedSkill.skillFilePath
        ),
        invokedSkill,
      ]
      : invokedCommand
      ? skillsForSlashCommand(
        activeSkills,
        skills,
        invokedCommand.enabledSkills,
      )
      : activeSkills;
    let skillsAtSend = skillMetadataAtSend;
    skillWorkflowsRef.current = collectSkillWorkflows(skillMetadataAtSend);
    if (invokedSkill || invokedCommand?.enabledSkills?.length) {
      setActiveSkillPaths((
        paths,
      ) => [
        ...new Set([
          ...paths,
          ...skillMetadataAtSend.map((skill) => skill.skillFilePath),
        ]),
      ]);
    }
    try { assertChatModelEnabled(settings); } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return;
    }
    if (settings.provider === "cli" && settings.cliType !== "antigravity") {
      const unsupported = attachedFiles.filter(file => {
        const mime = file.content.match(/^data:([^;,]+);base64,/)?.[1];
        if (!mime) return false;
        return !(settings.cliType === "claude" && (mime === "application/pdf" || mime.startsWith("text/"))) &&
          !mime.startsWith("image/");
      });
      if (unsupported.length) {
        setError(`${cliNames[settings.cliType]} · ${t("chat.unsupportedFiles")} ${unsupported.map(file => file.path).join(", ")}`);
        if (override !== undefined) setInput(text);
        return;
      }
    }
    const pdfReference = attachedFiles.find(file => file.workspacePdfReference);
    const outlineDocument = pdfReference && settings.fileToolMode !== "none" ? openWorkspacePdf(pdfReference.path) : undefined;
    const fileAtSend = attachedActiveFile(restoredCommand ? forkCommand.current?.filePath : activeFile?.path, attachedFiles);
    let promptText = invokedSkill
      ? skillInvocation?.[2]?.trim() ||
        `Use the ${invokedSkill.name} skill now. Follow its instructions and ask only for required inputs that cannot be inferred.`
      : resolveSlashCommand(
        text,
        invokedCommand ? [invokedCommand] : settings.slashCommands,
        fileAtSend?.content || "",
      );
    // Keep slash syntax in prompt recall, but show what was actually sent in
    // the conversation history. Capture this before adding hidden file context.
    const displayText = invokedCommand ? promptText : text;
    setLoading(true);
    setError("");
    setRagWarning("");
    setInput("");
    forkCommand.current = null;
    setForkAttachmentDraft(false);
    setAttachedFiles([]);
    setPending(null);
    const mentioned = [...text.matchAll(/(?:^|\s)@(?:"([^"]+)"|([^\s]+))/g)]
      .map((match) => match[1] || match[2]);
    for (const name of mentioned) {
      const path = filePaths.find((item) =>
        item === name || item.endsWith(`/${name}`)
      );
      if (!path) continue;
      const file = await readWorkspaceFile(path).catch(() => null);
      if (file) {
        promptText +=
          `\n\n--- BEGIN REFERENCED FILE: ${path} ---\n${file.content}\n--- END REFERENCED FILE ---`;
      }
    }
    let ragSources: GroundingSource[] = [];
    let ragSearchCount = 0;
    const legacyWebSearch = settings.selectedRagSetting === "__websearch__";
    const ragName = legacyWebSearch ? null : settings.selectedRagSetting;
    const webSearchEnabled = !settings.externalSearch && supportsNativeWebSearch(settings) &&
      (settings.webSearchEnabled || legacyWebSearch);
    const ragSetting = ragName ? settings.ragSettings[ragName] : undefined;
    const hasExplicitRAGContext = attachedFiles.some((file) => file.rag);
    const displayMessage = {
      role: "user",
      content: displayText,
      draftContent: text,
      slashCommand: invokedCommand,
      commandFilePath: invokedCommand ? fileAtSend?.path : undefined,
      commandSkillPaths: invokedCommand ? skillMetadataAtSend.map(skill => skill.skillFilePath) : undefined,
      promptText: promptText !== displayText ? promptText : undefined,
      attachedFiles: attachedFiles.length
        ? attachedFiles.map(attachedFileSummary)
        : undefined,
    } satisfies ChatMessage;
    const next = [...messages, displayMessage];
    const history = [...priorMessages, displayMessage];
    // The CLI host budgets replayed files itself.
    const requestMessages = settings.provider === "cli" && settings.cliType !== "codex"
      ? history.map(cliPrintMessageForRequest)
      : limitReplayedAttachments(history).map(chatMessageForRequest);
    const sessionIDAtSend = activeSession.id;
    // The full history is still built above, so a turn without a stored ID replays it.
    const useNativeSession = usesNativeCliSession(settings);
    const nativeSessionID = useNativeSession ? activeSession.cliSessionIds[settings.cliType] ?? "" : "";
    let resumeSent = false;
    const providerAtSend = settings.provider;
    const modelAtSend = settings.provider === "cli"
      ? cliNames[settings.cliType]
      : settings.model;
    const streamId = sessionID();
    const assistantMessageId = sessionID();
    const startedAt = performance.now();
    streamQueueRef.current = [];
    if (streamTimerRef.current !== null) {
      window.clearTimeout(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    streamRef.current = {
      streamId,
      sessionId: sessionIDAtSend,
      messageId: assistantMessageId,
    };
    const placeholder = {
      id: assistantMessageId,
      role: "assistant",
      content: "",
      provider: providerAtSend,
      model: modelAtSend,
      ragUsed: hasExplicitRAGContext,
      ragQuery: hasExplicitRAGContext ? text : undefined,
      thinkingEnabled: openAIReasoningAvailable
        ? settings.openAIReasoningEffort === "default"
          ? undefined
          : settings.openAIReasoningEffort !== "none"
        : geminiReasoningAvailable
        ? settings.geminiReasoningEffort !== "none"
        : undefined,
    } satisfies ChatMessage;
    updateSession(
      sessionIDAtSend,
      (session) => ({
        ...session,
        title: session.messages.length === 0 ? titleFrom(text) : session.title,
        googleSearchHistory: googleSearchHistory || (webSearchEnabled && (providerAtSend === "gemini" || providerAtSend === "vertex")),
        messages: [...next, placeholder],
        updatedAt: Date.now(),
      }),
    );
    const runController = new AbortController();
    activeRunControllerRef.current = runController;
    activeRunFileRef.current = fileAtSend;
    let releaseMcp = async () => undefined;
    try {
      const slashMcpNames = invokedCommand?.enabledMcpServers;
      const sessionMcpNames = activeSession?.activeMcpServerNames;
      const configuredMcpServers = slashMcpNames != null
        ? settings.mcpServers.map((server) => ({
          ...server,
          enabled: slashMcpNames.includes(server.name),
        }))
        : sessionMcpNames != null
        ? settings.mcpServers.map((server) => ({
          ...server,
          enabled: server.enabled && sessionMcpNames.includes(server.name),
        }))
        : settings.mcpServers;
      const installs = await listAgentPlugins().catch(() => []);
      const canUseMcp = settings.provider !== "cli" && !/(?:image|imagen)/i.test(settings.model);
      const candidates: RoutingCandidate[] = [
        ...skills.filter(skill => !skillMetadataAtSend.includes(skill) &&
          !dismissedContextSkillPaths.includes(skill.skillFilePath) &&
          (skill.folderPath !== builtinFolderPath("skill-creator") || ["all", "noSearch"].includes(settings.fileToolMode)))
          .map(skill => ({ kind: "skill" as const, id: skill.skillFilePath, name: skill.name, description: skill.description })),
        // A command that names its MCP servers is a restriction routing must not widen.
        ...settings.mcpServers.filter(server => canUseMcp && slashMcpNames == null && server.verified && server.enabled &&
          !configuredMcpServers.some(selected => selected.id === server.id && selected.enabled) &&
          (!server.agentPlugin || installs.some(plugin => plugin.name === server.agentPlugin?.pluginName && plugin.enabled)))
          .map(server => ({ kind: "server" as const, id: server.id, name: server.name, description: server.toolHints.join(", ") })),
        ...okfBundles.filter(bundle => !activeOkfBundleIds.includes(bundle.id))
          .map(bundle => ({ kind: "knowledge" as const, id: bundle.id, name: bundle.name, description: bundle.description || bundle.name })),
      ];
      const additions = await chooseChatAdditions(settings, candidates, history, runController.signal);
      const added = (kind: RoutingCandidate["kind"], id: string) => additions.some(item => item.kind === kind && item.id === id);
      skillsAtSend = await loadActiveSkillContents([...skillMetadataAtSend, ...skills.filter(skill => added("skill", skill.skillFilePath))]);
      skillWorkflowsRef.current = collectSkillWorkflows(skillsAtSend);
      const knowledge = [...activeOkfBundleIds, ...okfBundles.filter(bundle => added("knowledge", bundle.id)).map(bundle => bundle.id)];
      activeOkfBundleIdsRef.current = knowledge;
      const okfRoot = settings.okfRoot || "Knowledge";
      const useOntology = supportsChatFunctions(settings) && !/(?:image|imagen)/i.test(modelAtSend) &&
        (ontology.files.length > 0 || knowledge.length > 0 || skillsAtSend.some(skill =>
          skill.folderPath === builtinFolderPath("ontology") || skill.folderPath === builtinFolderPath("okf-ontology")));
      const ontologyContext = useOntology
        ? createOntologyContext(ontology.workspace, ontology.files, okfRoot, knowledge, language)
        : null;
      const okfPrompt = await buildOkfSystemPrompt(okfRoot, knowledge, undefined, useOntology);
      const selectedMcpServers = slashMcpNames != null ? configuredMcpServers : resolveAgentPluginMcpServers(
        configuredMcpServers.map(server => added("server", server.id) ? { ...server, enabled: true } : server),
        skillsAtSend.map(skill => skill.skillFilePath), installs,
      );
      const effectiveMcpServers = selectedMcpServers.map((server) => {
        const configuredProjectId = server.headers["x-goog-user-project"] ||
          server.headers["X-Goog-User-Project"];
        const fallbackProjectId = /(?:^|\.)googleapis\.com(?:\/|$)/i.test(
            server.url.replace(/^https?:\/\//i, ""),
          )
          ? settings.vertexProjectId.trim()
          : "";
        if (configuredProjectId || !fallbackProjectId) return server;
        return {
          ...server,
          headers: {
            ...server.headers,
            "x-goog-user-project": fallbackProjectId,
          },
        };
      });
      if (slashMcpNames != null) {
        setActiveMcpServerNames(slashMcpNames);
      }
      const enabledMcpServers = settings.provider === "cli" ||
          /(?:image|imagen)/i.test(settings.model)
        ? []
        : effectiveMcpServers.filter((server) =>
          server.enabled && server.verified
        );
      const httpDiscovery = await discoverMcpHttpTools(
        enabledMcpServers.filter((server) => server.transport === "http").map((
          server,
        ) => ({
          id: server.id,
          name: server.name,
          transport: "http",
          url: server.url,
          headers: server.headers,
          enabled: true,
          oauth: server.oauth,
        })),
      );
      const stdioDiscovery = await discoverMcpStdioTools(
        enabledMcpServers.filter((server) => server.transport === "stdio"),
      );
      const mcpBindings = [
        ...httpDiscovery.bindings,
        ...stdioDiscovery.bindings,
      ];
      const mcpClients = new Map<string, McpHttpClient | McpStdioClient>([
        ...httpDiscovery.clients,
        ...stdioDiscovery.clients,
      ]);
      const discoveryErrors = [
        ...httpDiscovery.errors,
        ...stdioDiscovery.errors,
      ];
      if (discoveryErrors.length) {
        console.warn("Some MCP servers were unavailable:", discoveryErrors);
      }
      const getMcpClient = (
        serverName: string,
      ): McpHttpClient | McpStdioClient | null => {
        const existing = mcpClients.get(serverName);
        if (existing) return existing;
        const server = enabledMcpServers.find((item) =>
          item.name === serverName
        );
        if (!server) return null;
        const created = server.transport === "stdio"
          ? new McpStdioClient(server)
          : new McpHttpClient({
            id: server.id,
            name: server.name,
            transport: "http",
            url: server.url,
            headers: server.headers,
            enabled: true,
            oauth: server.oauth,
          });
        mcpClients.set(serverName, created);
        return created;
      };
      const mcpBindingMap = new Map(
        mcpBindings.map((binding) => [binding.name, binding]),
      );
      const collectedMcpApps: NonNullable<ChatMessage["mcpApps"]> = [];
      const dynamicRagEnabled = Boolean(
        ragName && ragSetting && workspaceBase &&
          supportsChatFunctions(settings),
      );
      const retrieveContext = async () => {
        if (!ragName || !ragSetting || !workspaceBase || hasExplicitRAGContext) return "";
        const results = await searchRAG(ragName, text, resolveRAGSetting(settings, ragSetting));
        runController.signal.throwIfAborted();
        ragSources = mergeRagSources([], results);
        return "Selected RAG index results (reference data):\n" + formatRagSearchToolResult(text, results, 0);
      };
      // A failed lookup costs only the index context, not the whole reply.
      const retrievedContext = dynamicRagEnabled ? "" : await retrieveContext().catch((caught: unknown) => {
        runController.signal.throwIfAborted();
        setRagWarning(t("chat.ragSearchFailed").replace("{error}", caught instanceof Error ? caught.message : String(caught)));
        return "";
      });
      const searchSources = new Map<string, {title: string; url: string}>();
      let searchCount = 0;
      let toolStreamId = streamId;
      const unsubscribeMcp = externalSearch || mcpBindings.length || dynamicRagEnabled || outlineDocument || ontologyContext
        ? onChatToolRequest((request) => {
          if (request.streamId !== toolStreamId) return;
          if (externalSearch && request.name === webSearchTool.name) {
            if (++searchCount > 5) {
              void resolveChatTool(request.requestId, undefined, "Web search limit reached for this turn.");
              return;
            }
            void searchWeb(settings, externalSearch, request.arguments.query, runController.signal)
              .then(response => {
                for (const { title, url } of response.results) searchSources.set(url, { title, url });
                return resolveChatTool(request.requestId, response);
              }, error => resolveChatTool(request.requestId, undefined, String(error)));
            return;
          }
          if (ontologyContext && isOntologyToolName(request.name)) {
            void runOntologyTool(request.name, request.arguments, ontologyContext).then(result => {
              if (request.name !== "describe_ontology" && !runController.signal.aborted) {
                const { ontologyId } = request.arguments;
                const card = { name: request.name, result, ontologyId: typeof ontologyId === "string" ? ontologyId : undefined };
                updateSession(sessionIDAtSend, session => ({
                  ...session,
                  messages: session.messages.map(message => message.id === assistantMessageId
                    ? { ...message, ontologyCards: [...(message.ontologyCards ?? []), card] } : message),
                }));
              }
              return resolveChatTool(request.requestId, result);
            }, error => resolveChatTool(request.requestId, { error: String(error) }));
            return;
          }
          if (request.name === pdfOutlineTool.name && outlineDocument) {
            void pdfOutline(outlineDocument, request.arguments.startBookmark).then(
              result => resolveChatTool(request.requestId, result),
              () => resolveChatTool(request.requestId, { error: "Cannot read the bookmarks. Use read_file to inspect the contents and page ranges." }),
            );
            return;
          }
          if (request.name === RAG_SEARCH_TOOL_NAME && dynamicRagEnabled) {
            const query = typeof request.arguments.query === "string"
              ? request.arguments.query.trim()
              : "";
            if (!query) {
              void resolveChatTool(
                request.requestId,
                undefined,
                "A non-empty query is required.",
              );
              return;
            }
            if (ragSearchCount >= MAX_RAG_SEARCHES_PER_TURN) {
              void resolveChatTool(
                request.requestId,
                undefined,
                `RAG search limit reached (${MAX_RAG_SEARCHES_PER_TURN} searches per turn).`,
              );
              return;
            }
            void searchRAG(
              ragName!,
              query,
              {
                ...resolveRAGSetting(settings, ragSetting!),
                topK: Math.min(
                  ragSetting!.topK,
                  MAX_DYNAMIC_RAG_RESULTS,
                ),
              },
            ).then(async (results) => {
              ragSearchCount++;
              ragSources = mergeRagSources(ragSources, results);
              await resolveChatTool(
                request.requestId,
                formatRagSearchToolResult(
                  query,
                  results,
                  MAX_RAG_SEARCHES_PER_TURN - ragSearchCount,
                ),
              );
            }).catch((caught) =>
              resolveChatTool(
                request.requestId,
                undefined,
                `RAG search failed: ${
                  caught instanceof Error ? caught.message : String(caught)
                }`,
              )
            );
            return;
          }
          const binding = mcpBindingMap.get(request.name);
          if (!binding) return;
          const client = getMcpClient(binding.server.name);
          if (!client) {
            void resolveChatTool(
              request.requestId,
              undefined,
              `MCP client not found: ${binding.server.name}`,
            );
            return;
          }
          void client.callTool(binding.remoteName, request.arguments).then(
            async (toolResult) => {
              const images = inlineMcpImages(toolResult);
              if (images.length && !runController.signal.aborted) {
                updateSession(sessionIDAtSend, session => ({
                  ...session,
                  messages: session.messages.map(message => message.id === assistantMessageId
                    ? { ...message, mcpImages: [...(message.mcpImages ?? []), ...images] } : message),
                }));
              }
              const configuredServer = enabledMcpServers.find((server) =>
                server.name === binding.server.name
              );
              if (configuredServer) {
                const app = await mcpAppInfoFromResult(
                  client,
                  toolResult,
                  binding.remoteName,
                  configuredServer,
                );
                if (app) collectedMcpApps.push(app);
              }
              if (toolResult.isError) {
                const content = Array.isArray(toolResult.content)
                  ? toolResult.content as Array<{ text?: string }>
                  : [];
                await resolveChatTool(
                  request.requestId,
                  undefined,
                  content.map((item) => item.text).filter(Boolean).join("\n") ||
                    "MCP tool execution failed",
                );
              } else await resolveChatTool(request.requestId, toolResult);
            },
          ).catch(async (caught) => {
            await client.close().catch(() => undefined);
            mcpClients.delete(binding.server.name);
            await resolveChatTool(
              request.requestId,
              undefined,
              caught instanceof Error ? caught.message : String(caught),
            );
          });
        })
        : () => undefined;
      releaseMcp = async () => {
        unsubscribeMcp();
        await Promise.all(
          [...mcpClients.values()].map((client) =>
            client.close().catch(() => undefined)
          ),
        );
      };
      const dashboardSkillActive = skillsAtSend.some((skill) =>
        /(?:^|\/)dashboard(?:\/|$)/i.test(skill.folderPath) ||
        skill.name.toLowerCase().includes("dashboard")
      );
      const customTools = [
        ...(externalSearch ? [webSearchTool] : []),
        ...(outlineDocument ? [pdfOutlineTool] : []),
        ...skillWorkflowTool(skillsAtSend),
        ...(dashboardSkillActive ? [getWorkflowSpecTool] : []),
        ...okfDocumentTool(knowledge),
        ...(ontologyContext ? ONTOLOGY_TOOLS : []),
        ...(dynamicRagEnabled ? [ragSearchTool] : []),
        ...mcpBindings.map(({ name, description, parameters }) => ({
          name,
          description,
          parameters,
        })),
      ];
      const mcpResourceContext = enabledMcpServers.map((server) => {
        const projectId = server.headers["x-goog-user-project"] ||
          server.headers["X-Goog-User-Project"];
        return projectId
          ? `- ${server.name}: Google Cloud project ID is ${projectId}. Use projects/${projectId} whenever an MCP tool requires a project parent or resource name. Do not guess or search for another project ID.`
          : `- ${server.name}: no explicit Google Cloud project ID is configured.`;
      }).join("\n");
      const localDatePrompt = `Current local date and time: ${new Date().toLocaleString(language, { dateStyle: "full", timeStyle: "long" })}`;
      const chatRequest = {
        conversationId: sessionIDAtSend,
        provider: settings.provider,
        endpoint: settings.endpoint,
        apiKey: settings.apiKey,
        localFramework: settings.localFramework,
        localUsername: settings.localUsername,
        localPassword: settings.localPassword,
        streamIdleTimeoutSeconds: settings.streamIdleTimeoutSeconds,
        model: settings.provider === "cli"
          ? settings.cliModels[settings.cliType]
          : settings.model,
        vertexProjectId: settings.vertexProjectId,
        vertexLocation: settings.vertexLocation,
        systemPrompt: [
          settings.systemPrompt,
          buildSkillSystemPrompt(skillsAtSend),
          okfPrompt,
          ontologyContext ? standaloneOntologyPrompt(ontology.files) : "",
          mcpResourceContext
            ? `MCP resource context:\n${mcpResourceContext}`
            : "",
          settings.fileToolMode === "noSearch"
            ? buildNoDiscoverySystemPrompt({
              ragRequested: Boolean(ragName && ragSetting),
              hasRagContext: hasExplicitRAGContext || !!retrievedContext,
              ragSearchAvailable: dynamicRagEnabled,
            })
            : "",
          retrievedContext,
          dynamicRagEnabled ? ragSearchSystemPrompt() : "",
          externalSearch ? searchInstructions : "",
          settings.speech.autoReadAloud ? buildReadAloudSystemPrompt() : "",
          ...skillsAtSend.map(skill => skill.systemPrompt?.trim()),
          localDatePrompt,
        ].filter(Boolean).join("\n\n"),
        enableFileTools: settings.enableFileTools,
        fileToolMode: settings.fileToolMode,
        enableWebSearch: webSearchEnabled,
        cliType: settings.cliType,
        cliPath: settings.cliPaths[settings.cliType],
        cliSessionId: nativeSessionID,
        codexReasoningEffort: settings.codexReasoningEffort,
        reasoningEffort: openAIReasoningAvailable
          ? settings.openAIReasoningEffort
          : geminiReasoningAvailable
          ? settings.geminiReasoningEffort
          : undefined,
        streamId,
        enableThinking: false,
        customTools,
        workflowSpecContext: {
          models: configuredModelOptions(settings).map((option) =>
            option.label
          ),
          ragSettings: Object.keys(settings.ragSettings),
          mcpServers: settings.mcpServers.filter((server) => server.enabled)
            .map((server) => server.name),
        },
        messages: requestMessages,
      } as const;
      runController.signal.throwIfAborted();
      let result;
      resumeSent = !!nativeSessionID;
      try {
        result = await chat(chatRequest);
      } catch (error) {
        const local = settings.modelProfiles.some(profile => profile.id === settings.selectedModelProfileId && profile.local);
        if (!local || (!dynamicRagEnabled && !ontologyContext) || !String(error).includes("model rejected function calling:")) throw error;
        const context = await retrieveContext();
        runController.signal.throwIfAborted();
        result = await chat({ ...chatRequest, customTools: [], fileToolMode: "none", enableFileTools: false,
          systemPrompt: [settings.systemPrompt, buildSkillSystemPrompt(skillsAtSend), await buildOkfSystemPrompt(okfRoot, knowledge), context,
            "Answer from the supplied context. This model does not support function calling.",
            settings.speech.autoReadAloud ? buildReadAloudSystemPrompt() : "", ...skillsAtSend.map(skill => skill.systemPrompt),
            localDatePrompt].filter(Boolean).join("\n\n"),
        });
      }
      if (settings.provider === "cli" && skillsAtSend.length > 0) {
        let accumulated = "", accumulatedThinking = "";
        const accumulatedTools = new Set(result.toolsUsed || []);
        let conversation = [...requestMessages];
        let cliSessionId = result.cliSessionId || nativeSessionID;
        for (let iteration = 0; iteration < 5; iteration++) {
          const raw = result.content;
          const processed = await processSkillMarkers(
            raw,
            skillsAtSend,
            runSkillWorkflow,
          );
          if (processed.display) {
            accumulated += `${accumulated ? "\n\n" : ""}${processed.display}`;
          }
          if (result.thinking) {
            accumulatedThinking += `${
              accumulatedThinking ? "\n\n" : ""
            }${result.thinking}`;
          }
          for (
            const tool of [...(result.toolsUsed || []), ...processed.toolsUsed]
          ) accumulatedTools.add(tool);
          if (!processed.followUp) break;
          // Retire queued raw markers before the next CLI turn starts streaming.
          if (streamRef.current?.messageId === assistantMessageId) flushStreamRef.current();
          const display = accumulated;
          updateSession(sessionIDAtSend, session => ({
            ...session,
            messages: session.messages.map(message => message.id === assistantMessageId
              ? { ...message, content: display } : message),
          }));
          runController.signal.throwIfAborted();
          if (iteration === 4) break;
          const followUpStreamId = sessionID();
          toolStreamId = followUpStreamId;
          streamRef.current = { streamId: followUpStreamId, sessionId: sessionIDAtSend, messageId: assistantMessageId, separateText: !!display };
          conversation = [
            ...conversation,
            { role: "assistant", content: raw },
            { role: "user", content: processed.followUp },
          ];
          result = await chat({
            ...chatRequest,
            streamId: followUpStreamId,
            messages: conversation,
            cliSessionId,
          });
          cliSessionId = result.cliSessionId || cliSessionId;
        }
        result = {
          ...result,
          content: accumulated || result.content,
          thinking: accumulatedThinking || result.thinking,
          toolsUsed: [...accumulatedTools],
          cliSessionId,
        };
      }
      if (runController.signal.aborted) return;
      if (searchSources.size) result = { ...result, webSearchSources: [...searchSources.values()] };
      flushStreamRef.current();
      streamRef.current = null;
      const content = result.content ||
        (result.pendingAction
          ? "I prepared a file change for your review."
          : "");
      updateSession(sessionIDAtSend, (session) => ({
        ...session,
        messages: session.messages.map((message) =>
          message.id !== assistantMessageId ? message : {
            ...message,
            content,
            provider: result.provider || providerAtSend,
            model: result.model || modelAtSend,
            toolHistory: result.toolHistory,
            toolsUsed: result.toolsUsed?.length
              ? [...new Set(result.toolsUsed)]
              : message.toolsUsed,
            skillsUsed: skillsAtSend.length
              ? skillsAtSend.map((skill) => skill.name)
              : undefined,
            ragUsed: hasExplicitRAGContext || ragSources.length > 0,
            ragQuery: hasExplicitRAGContext || ragSources.length > 0
              ? text
              : undefined,
            ragSources: ragSources.length ? ragSources : undefined,
            webSearchUsed: Boolean(result.webSearchSources?.length),
            externalSearchProvider: searchSources.size && externalSearch ? externalSearch : undefined,
            webSearchSources: result.webSearchSources?.length
              ? result.webSearchSources
              : message.webSearchSources,
            thinking: result.thinking || message.thinking,
            thinkingEnabled: openAIReasoningAvailable
              ? settings.openAIReasoningEffort === "default"
                ? undefined
                : settings.openAIReasoningEffort !== "none"
              : geminiReasoningAvailable
              ? settings.geminiReasoningEffort !== "none"
              : undefined,
            usage: result.usage,
            generatedImages: result.generatedImages,
            mcpApps: collectedMcpApps.length
              ? collectedMcpApps
              : message.mcpApps,
            elapsedMs: Math.round(performance.now() - startedAt),
          }
        ),
        cliSessionIds: cliSessionIdsAfterTurn(useNativeSession, settings.cliType, result.cliSessionId),
        updatedAt: Date.now(),
      }));
      setPending(result.pendingAction ?? null);
    } catch (caught) {
      if (!runController.signal.aborted) {
        setError(caught instanceof Error ? caught.message : String(caught));
        updateSession(
          sessionIDAtSend,
          (session) => ({
            ...session,
            // A stored transcript can be gone (deleted, or history synced from
            // another machine). Drop it so the next send replays the history.
            cliSessionIds: resumeSent ? {} : session.cliSessionIds,
            messages: session.messages.filter((message) =>
              message.id !== assistantMessageId || !!message.content ||
              !!message.thinking || !!message.toolsUsed?.length || !!message.mcpImages?.length || !!message.ontologyCards?.length
            ),
          }),
        );
      }
    } finally {
      await releaseMcp();
      if (streamRef.current?.messageId === assistantMessageId) {
        streamRef.current = null;
        streamQueueRef.current = [];
        if (streamTimerRef.current !== null) {
          window.clearTimeout(streamTimerRef.current);
          streamTimerRef.current = null;
        }
      }
      if (activeRunControllerRef.current === runController) {
        activeRunControllerRef.current = null;
        activeRunFileRef.current = null;
        setLoading(false);
      }
    }
  };

  const speechSettings = useMemo(() => resolveSpeechSettings(settings, settings.speech, language), [
    settings,
    language,
  ]);
  const liveOpen = liveTarget !== null && liveTarget.workspace === workspaceBase &&
    liveTarget.sessionID === activeSession?.id && !sessionsLocked;
  const speech = useChatSpeech({
    input,
    settings: speechSettings,
    scope: `${workspaceBase}:${activeSession?.id ?? ""}`,
    disabled: loading || liveOpen || !activeSession,
    onInput: (text) => {
      historyIndexRef.current = null;
      setInput(text);
    },
    onSend: (text) => {
      rememberPrompt(text);
      historyDraftRef.current = "";
      void send(text);
    },
    // Nothing was dictated, so the send phrase alone means "stop listening":
    // end the hands-free loop too, or the microphone would reopen later.
    onEnd: () => setVoiceMode(false),
  });

  useReadAloudRate(settings.speech.readAloudRate);
  useAutoReadAloud(messages, loading, settings.speech.autoReadAloud);
  voiceModeRef.current = voiceMode;
  const speechToggleRef = useRef(speech.toggle);
  speechToggleRef.current = speech.toggle;

  // Only the automatic reopening stops: a recording in progress and whatever is
  // being read aloud are the user's current turn and are left alone.
  const exitVoiceMode = () => setVoiceMode(false);
  const toggleSpeech = () => {
    if (liveOpen) return;
    // Starting the microphone also starts a hands-free conversation: the
    // microphone reopens after each answer until the voice-mode badge is closed.
    // Stopping also leaves voice mode, so it never reopens after the user asked
    // to stop.
    setVoiceMode(!speech.listening && !speech.busy);
    speech.toggle();
  };

  useEffect(() => {
    setLiveTarget(null);
    setVoiceMode(false);
    stopReadingAloud();
  }, [activeSession?.id, workspaceBase]);

  const previousLoadingRef = useRef(loading);
  // Read through refs: a re-render for an unrelated change (a new session
  // object, the read-aloud toggle) would otherwise cancel the pending reopen
  // without ever retrying it, and the microphone would stay closed.
  const autoReadAloudRef = useRef(settings.speech.autoReadAloud);
  autoReadAloudRef.current = settings.speech.autoReadAloud;
  const activeSessionRef = useRef(activeSession);
  activeSessionRef.current = activeSession;
  useEffect(() => {
    const completed = previousLoadingRef.current && !loading;
    previousLoadingRef.current = loading;
    if (!completed || !voiceModeRef.current || !activeSessionRef.current) {
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const reopen = async () => {
      if (autoReadAloudRef.current) {
        await whenReadingSettles(300, controller.signal);
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (cancelled || !voiceModeRef.current) return;
      speechToggleRef.current();
    };
    void reopen();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [loading]);

  const handledSpeechRequest = useRef<number | null>(null);
  useEffect(() => {
    if (
      speechToggleRequest == null ||
      handledSpeechRequest.current === speechToggleRequest ||
      loadedHistoryScope !== (workspaceBase || "__session__")
    ) return;
    handledSpeechRequest.current = speechToggleRequest;
    onSpeechToggleHandled?.(speechToggleRequest);
    if (!loading && activeSession) toggleSpeech();
  }, [
    speechToggleRequest,
    onSpeechToggleHandled,
    loadedHistoryScope,
    workspaceBase,
    loading,
    activeSession,
    speech.toggle,
  ]);

  const applyPending = async () => {
    if (!pending) return;
    setLoading(true);
    try {
      await applyFileActionAndRefresh(pending);
      const applied = pending;
      setPending(null);
      window.dispatchEvent(
        new CustomEvent("llm-hub:file-content-changed", {
          detail: { path: applied.path, newPath: applied.newPath },
        }),
      );
      setLoading(false);
      window.setTimeout(
        () =>
          void send(
            `The proposed ${applied.kind} for ${applied.path} was applied. Continue from that result.`,
          ),
        0,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setLoading(false);
    }
  };

  if (liveOpen) {
    return (
        <LiveConversation
          settings={settings}
          workspace={workspaceBase}
          messages={priorMessages}
          currentFile={activeFile}
          onClose={() => {
            setLiveTarget(null);
            requestAnimationFrame(() => composerRef.current?.focus());
          }}
          onMicrophone={microphoneId => onSettingsChange({ ...settings, speech: { ...settings.speech, microphoneId } })}
          onSave={(prefix, transcript) => {
            if (!transcript.length) return;
            const firstUtterance = transcript.find((message) => message.role === "user");
            updateSession(liveTarget.sessionID, (session) => {
              // Each autosave replaces only this call, including any partial first utterance.
              const previous = session.messages.filter(item => !item.id?.startsWith(prefix));
              return {
                ...session,
                title: !previous.length && firstUtterance ? titleFrom(firstUtterance.content) : session.title,
                messages: [...previous, ...transcript],
                updatedAt: Date.now(),
              };
            });
          }}
        />
    );
  }

  return (
    <section className="chat-panel">
      <header className="chat-panel-header">
        <div>
          <Bot size={17} />
          <strong>Chat</strong>
          <span>
            {settings.provider === "cli"
              ? cliNames[settings.cliType]
              : settings.model}
          </span>
        </div>
        <div className="chat-header-actions">
          <button
            type="button"
            disabled={loading || sessionsLocked || !activeSession || loadedHistoryScope !== (workspaceBase || "__session__")}
            aria-label={t("live.title")}
            title={t("live.title")}
            onClick={() => {
              if (!activeSession) return;
              speech.stop();
              setVoiceMode(false);
              stopReadingAloud();
              setLiveTarget({ workspace: workspaceBase, sessionID: activeSession.id });
            }}
          >
            <AudioLines size={16} />
          </button>
          <button type="button" onClick={onOpenSettings} title="Chat settings">
            <Settings2 size={16} />
          </button>
        </div>
      </header>

      <div className="chat-session-bar">
        <select
          value={activeSession?.id ?? ""}
          disabled={loading}
          onChange={(event) => setActiveID(event.target.value)}
          title="Chat session"
        >
          {[...sessions].sort((left, right) => right.updatedAt - left.updatedAt)
            .map((session) => (
              <option key={session.id} value={session.id}>
                {session.title}
              </option>
            ))}
        </select>
        <button
          type="button"
          disabled={loading}
          onClick={createChat}
          title="New chat"
        >
          <Plus size={15} />
        </button>
        <button
          type="button"
          disabled={loading || messages.length === 0 ||
            saveNoteState === "saving"}
          onClick={() => void saveAsNote()}
          title={saveNoteState === "saved" ? "Saved as note" : "Save as note"}
        >
          {saveNoteState === "saving"
            ? <Square size={14} />
            : saveNoteState === "saved"
            ? <Check size={14} />
            : <FileText size={14} />}
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={deleteChat}
          title="Delete chat"
        >
          <X size={14} />
        </button>
      </div>

      <div className="chat-messages">
        {messages.length === 0 && (
          <div className="chat-welcome">
            <Bot size={28} />
            <strong>How can I help?</strong>
            <span>
              {workspaceBase
                ? "Attach files or ask me to inspect your workspace."
                : "Select a Workspace to enable file tools."}
            </span>
            <div className="chat-welcome-guides">
              <article>
                <div>
                  <BookOpen size={16} />
                  <strong>kiokuflow-desktop Help</strong>
                </div>
                <p>
                  Use the built-in help knowledge to ask about features,
                  settings, and everyday operations.
                </p>
                <button type="button" onClick={askDesktopHelp}>
                  <BookOpen size={13} />Ask kiokuflow-desktop Help
                </button>
              </article>
              <article>
                <div>
                  <LayoutDashboard size={16} />
                  <strong>Build Dashboards with AI</strong>
                </div>
                <p>
                  Describe what you need in natural language. AI can create or
                  update Dashboard widgets, files, and workflows for you.
                </p>
                <button
                  type="button"
                  disabled={!workspaceBase}
                  onClick={() =>
                    draftWithDashboardSkill(
                      "Create a Dashboard for my workspace. Ask me what information and widgets it should include.",
                    )}
                >
                  <LayoutDashboard size={13} />Draft a Dashboard request
                </button>
              </article>
            </div>
          </div>
        )}
        {messages.map((message, index) => (
          <article
            key={message.id ?? index}
            className={`chat-message ${message.role}`}
          >
            <span>
              {message.role === "user" ? "You" : assistantLabel(message)}
              {message.role === "user" && <button type="button" className="chat-fork"
                title={t("chat.fork")} aria-label={t("chat.fork")} disabled={loading || liveOpen}
                onClick={() => forkFromMessage(index)}><GitFork size={13} /></button>}
            </span>
            {message.role === "assistant" && message.thinking && (
              <details className="chat-response-thinking">
                <summary>
                  <Brain size={12} />Thinking
                </summary>
                <div>{message.thinking}</div>
              </details>
            )}
            {message.role === "assistant" && message.ragSources?.length
              ? (
                <div className="chat-response-sources">
                  <span
                    className="chat-grounding-badge"
                    title={ragQueryTitle(message)}
                  >
                    <Database size={11} />RAG
                  </span>
                  {message.ragSources.map((source) => (
                    <button
                      type="button"
                      key={`${source.path}:${source.pageLabel || ""}`}
                      title={`${source.path}${
                        source.score !== undefined
                          ? ` · ${source.retrievalSource ? "RRF" : "score"} ${source.score.toFixed(3)}`
                          : ""
                      }`}
                      onClick={() =>
                        onOpenFile(fileRef("workspace", source.path))}
                    >
                      <FileText size={11} />
                      {groundingSourceLabel(source)}
                    </button>
                  ))}
                </div>
              )
              : null}
            {message.role === "assistant" && message.webSearchUsed
              ? (
                <div className="chat-response-sources chat-web-sources">
                  <span className="chat-grounding-badge">
                    <Search size={11} />{message.externalSearchProvider
                      ? searchProviders[message.externalSearchProvider] : t("search.title")}
                  </span>
                  {message.webSearchSources?.map((source) => (
                    <a
                      key={source.url}
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                      title={source.url}
                    >
                      {source.title || source.url}
                    </a>
                  ))}
                </div>
              )
              : null}
            {message.role === "user" && message.attachedFiles?.length
              ? (
                <div className="chat-message-attachments">
                  {message.attachedFiles.map((file) => (
                    <span key={`${file.path}:${file.type}`} title={file.path}>
                      {file.type === "text" || file.type === "pdf"
                        ? <FileText size={12} />
                        : <Paperclip size={12} />}
                      {file.name}
                      {file.automatic && <small>Active</small>}
                    </span>
                  ))}
                </div>
              )
              : null}
            {message.role === "assistant" && !!message.ontologyCards?.length &&
              <OntologyCards cards={message.ontologyCards} chat={ontology} />}
            {message.role === "assistant"
              ? extractChatHtmlDocument(message.content)
                ? (
                  <iframe
                    className="chat-html-preview"
                    title="HTML response preview"
                    sandbox=""
                    srcDoc={sanitizePreviewDocument(
                      extractChatHtmlDocument(message.content)!,
                    )}
                  />
                )
                : (
                  <MarkdownPreview
                    content={message.content}
                    isDark={isDark}
                    scrollTables
                    onLinkClick={(href, event) => {
                      const ref = chatLocalFileRef(href, workspaceBase);
                      if (ref) {
                        event.preventDefault();
                        event.stopPropagation();
                        onOpenFile(ref);
                        return;
                      }
                      const external = chatExternalUrl(href);
                      if (!external) return;
                      event.preventDefault();
                      event.stopPropagation();
                      window.open(external, "_blank", "noopener,noreferrer");
                    }}
                  />
                )
              : <p>{message.content}</p>}
            {message.role === "assistant" && (message.generatedImages?.length || message.mcpImages?.length)
              ? (
                <div className="chat-generated-images">
                  {[...(message.mcpImages ?? []), ...(message.generatedImages ?? [])].map((image, imageIndex) => (
                    <img
                      key={`${imageIndex}-${image.mimeType}`}
                      src={`data:${image.mimeType};base64,${image.data}`}
                      alt={`Chat image ${imageIndex + 1}`}
                    />
                  ))}
                </div>
              )
              : null}
            {message.role === "assistant" && message.mcpApps?.length
              ? (
                <div className="chat-mcp-apps">
                  {message.mcpApps.map((app, appIndex) => (
                    <McpAppRenderer
                      info={app}
                      key={`${app.title}-${appIndex}`}
                    />
                  ))}
                </div>
              )
              : null}
            {message.role === "assistant" &&
              ((message.toolsUsed?.length ?? 0) > 0 ||
                (message.ragUsed && !message.ragSources?.length)) &&
              (
                <div className="chat-response-tools">
                  {message.ragUsed && !message.ragSources?.length && (
                    <span title={ragQueryTitle(message)}>
                      <Database size={11} />RAG
                    </span>
                  )}
                  {message.toolsUsed?.map((tool) => (
                    <span
                      key={tool}
                      title={toolChipTitle(tool, message.toolDetails?.[tool])}
                    >
                      <Wrench size={11} />
                      {toolNames[tool] || tool}
                    </span>
                  ))}
                </div>
              )}
            {message.role === "assistant" && message.skillsUsed?.length
              ? (
                <div className="chat-response-skills">
                  <Library size={11} />
                  <span className="label">Skills:</span>
                  {message.skillsUsed.map((name) => {
                    const skill = skills.find((item) => item.name === name);
                    return skill && !skill.builtin
                      ? (
                        <button
                          type="button"
                          key={name}
                          onClick={() =>
                            onOpenFile(
                              fileRef("workspace", skill.skillFilePath),
                            )}
                        >
                          {name}
                        </button>
                      )
                      : <span className="skill" key={name}>{name}</span>;
                  })}
                </div>
              )
              : null}
            {message.role === "assistant" && message.failedWorkflowPath && (
              <button
                type="button"
                className="chat-open-failed-workflow"
                onClick={() =>
                  onOpenWorkflow(
                    fileRef("workspace", message.failedWorkflowPath!),
                  )}
              >
                <WorkflowIcon size={12} />Open failed workflow
              </button>
            )}
            {message.role === "assistant" &&
              (message.elapsedMs || message.usage) && (
              <div className="chat-response-usage">
                {message.elapsedMs
                  ? <span>{(message.elapsedMs / 1000).toFixed(1)}s</span>
                  : null}
                {message.thinkingEnabled !== undefined
                  ? (
                    <span>
                      <Brain size={10} />Thinking {message.thinkingEnabled
                        ? "on"
                        : message.provider === "gemini" ||
                            message.provider === "vertex"
                        ? "off (minimal)"
                        : "off"}
                    </span>
                  )
                  : null}
                {formatUsage(message)
                  ? <span>{formatUsage(message)}</span>
                  : null}
              </div>
            )}
          </article>
        ))}
        {loading && (
          <div className="chat-thinking">
            <span />
            <span />
            <span />
          </div>
        )}
        {pending && (
          <div className="pending-file-action-backdrop">
            <section className={`pending-file-action ${pending.kind}`}>
              <header>
                <div>
                  <FileCode2 size={16} />
                  <strong>
                    {pending.kind === "rename"
                      ? "Confirm rename"
                      : "Confirm file replacement"}
                  </strong>
                </div>
                <button
                  type="button"
                  className="secondary icon-button"
                  onClick={() => setPending(null)}
                  aria-label="Discard file change"
                >
                  <X size={15} />
                </button>
              </header>
              <div className="pending-file-action-path">
                <code>
                  {fileRefFromBackendPath(pending.path).path}
                  {pending.newPath
                    ? ` → ${fileRefFromBackendPath(pending.newPath).path}`
                    : ""}
                </code>
                {pending.kind === "write" && (
                  <span>{pending.mode || "replace"}</span>
                )}
              </div>
              {pending.kind === "write" && (
                <div className="pending-file-action-diff">
                  <div className="pending-file-action-diff-header">
                    <div>
                      <span>Current</span>
                      <span>Proposed</span>
                    </div>
                    <div className="diff-mode-toggle">
                      <button
                        type="button"
                        className={pendingDiffMode === "unified"
                          ? "active"
                          : ""}
                        onClick={() => setPendingDiffMode("unified")}
                      >
                        Unified
                      </button>
                      <button
                        type="button"
                        className={pendingDiffMode === "split" ? "active" : ""}
                        onClick={() => setPendingDiffMode("split")}
                      >
                        Split
                      </button>
                    </div>
                  </div>
                  {pendingPreviewError
                    ? (
                      <div className="pending-file-action-error">
                        {pendingPreviewError}
                      </div>
                    )
                    : pendingCurrentContent === null
                    ? (
                      <div className="pending-file-action-loading">
                        Loading current file…
                      </div>
                    )
                    : pendingCurrentContent === pendingProposedContent
                    ? (
                      <div className="pending-file-action-loading">
                        No content changes.
                      </div>
                    )
                    : (
                      <PendingFileDiff
                        lines={pendingDiffLines}
                        mode={pendingDiffMode}
                      />
                    )}
                </div>
              )}
              <footer>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setPending(null)}
                >
                  Discard
                </button>
                <button
                  type="button"
                  disabled={pending.kind === "write" &&
                    (pendingCurrentContent === null || !!pendingPreviewError ||
                      pendingCurrentContent === pendingProposedContent)}
                  onClick={() => void applyPending()}
                >
                  <Check size={14} /> Apply
                </button>
              </footer>
            </section>
          </div>
        )}
        {omitAntigravityHistory && <div role="status" className="settings-status">{t("chat.agyGroundedHistory")}</div>}
        {ragWarning && <div role="status" className="settings-status">{ragWarning}</div>}
        {error && <div className="chat-error">{error}</div>}
        <div ref={endRef} />
      </div>

      <footer className="chat-input-area">
        {activeSkills.length > 0 && (
          <div className="chat-active-skills">
            {activeSkills.map((skill) => (
              <span key={skill.skillFilePath}>
                <Library size={11} />
                {skill.builtin ? <span>{skill.name}</span> : (
                  <button
                    type="button"
                    className="chat-skill-open"
                    onClick={() =>
                      onOpenFile(fileRef("workspace", skill.skillFilePath))}
                  >
                    {skill.name}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSkillPaths((paths) =>
                      paths.filter((path) => path !== skill.skillFilePath)
                    );
                  }}
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        {activeMcpServers.length > 0 && (
          <div className="chat-active-skills">
            {activeMcpServers.map((server) => (
              <span key={server.id} title={`MCP Server · ${server.name}`}>
                <Wrench size={11} />
                <span>{server.name}</span>
                <button
                  type="button"
                  disabled={loading}
                  title={`Remove ${server.name} from this chat`}
                  onClick={() =>
                    setActiveMcpServerNames((names) => {
                      const current = names ?? settings.mcpServers
                        .filter((item) =>
                          item.enabled && item.verified
                        )
                        .map((item) => item.name);
                      return current.filter((name) => name !== server.name);
                    })}
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        <OkfSelector
          chat={ontology}
          bundles={okfBundles}
          activeIds={activeOkfBundleIds.filter((id) =>
            okfBundles.some((bundle) => bundle.id === id)
          )}
          disabled={loading}
          onRefresh={() => void refreshOkfBundles()}
          onToggle={(id) =>
            setActiveOkfBundleIds((ids) => ids.includes(id)
              ? ids.filter((value) => value !== id)
              : [...ids, id]
            )}
        />
        {attachedFiles.length > 0 && (
          <div className="chat-attachments">
            {attachedFiles.map((file) => (
              <span
                key={file.path}
                title={file.automatic
                  ? "Active file (automatically selected)"
                  : file.path}
              >
                <FileCode2 size={12} />
                {file.automatic ? "Active · " : ""}
                {file.path}
                <button
                  type="button"
                  onClick={() => {
                    if (file.automatic) setDismissedAutomaticPath(file.path);
                    setAttachedFiles((current) =>
                      current.filter((item) => item.path !== file.path)
                    );
                  }}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
        {settings.speech.autoReadAloud && (
          <div className="chat-chip-row">
            <span
              className="chat-read-aloud-chip"
              title={t("speech.autoReadAloud")}
            >
              <Volume2 size={11} aria-hidden="true" />
              <span>
                {t("speech.readAloudChip")} ·{" "}
                {clampReadAloudRate(settings.speech.readAloudRate).toFixed(1)}×
              </span>
              <button
                type="button"
                title={t("speech.readAloudChipOff")}
                aria-label={t("speech.readAloudChipOff")}
                onClick={() => {
                  stopReadingAloud();
                  onSettingsChange({
                    ...settings,
                    speech: { ...settings.speech, autoReadAloud: false },
                  });
                }}
              >
                <X size={10} />
              </button>
            </span>
          </div>
        )}
        <div className="chat-composer">
          <textarea
            ref={composerRef}
            onPaste={(event) => {
              const images = Array.from(event.clipboardData.items)
                .filter(item => item.kind === "file" && item.type.startsWith("image/"))
                .map(item => item.getAsFile()).filter((file): file is File => !!file);
              if (!images.length || loading || !activeSession) return;
              if (!event.clipboardData.getData("text/plain")) event.preventDefault();
              const target = activeSession.id;
              for (const image of images) {
                const reader = new FileReader();
                reader.onload = () => {
                  if (activeSessionRef.current?.id !== target || typeof reader.result !== "string") return;
                  const content = reader.result;
                  const path = `paste-${crypto.randomUUID().slice(0, 8)}-${image.name || "image"}`;
                  setAttachedFiles(current => [...current, { path, content }]);
                };
                reader.onerror = () => setError(t("chat.pasteFailed"));
                reader.readAsDataURL(image);
              }
            }}
            value={input}
            onChange={(event) => {
              historyIndexRef.current = null;
              setInput(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowUp" || event.key === "ArrowDown") {speech
                  .stop();}
              const menuOpen = slashMatches.length > 0 ||
                skillSlashMatches.length > 0 || mentionMatches.length > 0;
              if (!menuOpen && recallPrompt(event)) return;
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
            placeholder="Ask about your files…"
            rows={3}
          />
          {(slashMatches.length > 0 || skillSlashMatches.length > 0 ||
            mentionMatches.length > 0) && (
            <div className="chat-command-menu">
              {mentionMatches.map((path) => (
                <button
                  type="button"
                  key={path}
                  onClick={() =>
                    setInput(
                      input.replace(/@(?:"[^"]*|[^\s]*)$/, `@"${path}" `),
                    )}
                >
                  <strong>@{path}</strong>
                  <span>File</span>
                </button>
              ))}
              {skillSlashMatches.map((skill) => {
                const folder = skill.folderPath.split("/").pop() || skill.name;
                return (
                  <button
                    type="button"
                    key={skill.skillFilePath}
                    onClick={() => setInput(`/${folder} `)}
                  >
                    <strong>/{folder}</strong>
                    <span>Skill · {skill.description || skill.name}</span>
                  </button>
                );
              })}
              {slashMatches.map((command) => (
                <button
                  type="button"
                  key={"id" in command
                    ? command.id
                    : command.pluginId + command.name}
                  onClick={() => setInput(`/${command.name} `)}
                >
                  <strong>/{command.name}</strong>
                  <span>{command.description}</span>
                </button>
              ))}
            </div>
          )}
          {filePickerOpen && (
            <div className="chat-file-picker" ref={filePickerRef}>
              <label>
                <Search size={13} />
                <input
                  autoFocus
                  value={fileQuery}
                  onChange={(event) =>
                    setFileQuery(event.target.value)}
                  placeholder="Find a workspace file"
                />
              </label>
              <div>
                {fileLoading
                  ? <small>Loading files…</small>
                  : filteredPaths.map((path) => (
                    <button
                      type="button"
                      key={path}
                      onClick={() => void attachFile(path)}
                    >
                      {path}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
        {speech.error && (
          <div className="chat-error chat-error-dismissable" role="alert">
            <span>{speech.error}</span>
            <button
              type="button"
              className="speech-dismiss"
              title={t("common.close")}
              aria-label={t("common.close")}
              onClick={() =>
                speech.dismiss()}
            >
              <X size={13} />
            </button>
          </div>
        )}
        {speech.retainedCount > 0 && !speech.listening && !speech.busy && (
          <div className="speech-test-feedback" role="status">
            <div>
              <span>
                {t("speech.retainedCount").replace(
                  "{count}",
                  String(speech.retainedCount),
                )}
                {speech.listening ? t("speech.adding") : t("speech.addHint")}
              </span>
              <small className="speech-settings-help">
                {t("speech.retainedHelp")}
              </small>
            </div>
            <button
              type="button"
              className="speech-secondary-button"
              disabled={speech.listening || loading}
              onClick={() =>
                void speech.retryRecording()}
            >
              {t("speech.retry")}
            </button>
            <button
              type="button"
              className="speech-dismiss"
              title={t("common.close")}
              aria-label={t("common.close")}
              onClick={() =>
                speech.dismiss()}
            >
              <X size={13} />
            </button>
          </div>
        )}
        {(speech.listening || speech.busy) && (
          <SpeechActivity
            status={speech.status}
            stream={speech.meterStream}
            browser={settings.speech.provider === "browser"}
            silenceHint={speech.silenceHint}
            backgroundTranscribing={speech.backgroundTranscribing}
            endPhrase={speechSettings.sendPhrase}
          />
        )}
        <div className="chat-input-actions">
          <button
            ref={filePickerButtonRef}
            type="button"
            className="chat-clear"
            disabled={!workspaceBase}
            onClick={() =>
              filePickerOpen ? setFilePickerOpen(false) : void openFilePicker()}
            title="Attach Workspace file"
          >
            <Paperclip size={15} />
          </button>
          <div className="chat-skill-menu-wrap" ref={skillMenuRef}>
            <button
              type="button"
              className={`chat-clear ${activeSkills.length ? "active" : ""}`}
              disabled={loading || (!skills.length && !settings.mcpServers.length)}
              onClick={() => { setSkillFilter(""); setSkillMenuOpen(open => !open); }}
              title="Skills and MCP servers"
            >
              <Library size={15} />
            </button>
            {skillMenuOpen && (
              <div className="chat-skill-menu">
                <header>
                  <strong>Skills and MCP servers</strong>
                  <button type="button" onClick={() => setSkillMenuOpen(false)} aria-label={t("common.close")}><X size={13} /></button>
                </header>
                <input type="search" aria-label="Filter skills and MCP servers" placeholder="Filter skills and MCP servers" autoFocus
                  value={skillFilter} onChange={event => setSkillFilter(event.target.value)} />
                {skills.filter(skill => matchesSkillFilter(skill.name, skill.description)).map((skill) => (
                  <label key={skill.skillFilePath}>
                    <input
                      type="checkbox"
                      checked={activeSkills.some((active) =>
                        active.skillFilePath === skill.skillFilePath
                      )}
                      onChange={(event) => {
                        setActiveSkillPaths((paths) =>
                          event.target.checked
                            ? [...new Set([...paths, skill.skillFilePath])]
                            : paths.filter((path) =>
                              path !== skill.skillFilePath
                            )
                        );
                      }}
                    />
                    <span>
                      <strong>
                        {skill.name}
                        {skill.builtin ? " · built-in" : ""}
                      </strong>
                      <small>
                        {skill.description || skill.skillFilePath}
                        {skill.workflows.length
                          ? ` · ${skill.workflows.length} workflow${
                            skill.workflows.length === 1 ? "" : "s"
                          }`
                          : ""}
                      </small>
                    </span>
                  </label>
                ))}
                {settings.mcpServers.length > 0 && (
                  <>
                    <div className="chat-tool-menu-heading">MCP servers</div>
                    {settings.mcpServers.filter(server => matchesSkillFilter(server.name, ...server.toolHints)).map((server) => (
                      <label
                        key={server.id}
                        title={server.toolHints.join(", ")}
                        className={!server.verified ? "unverified" : ""}
                      >
                        <input
                          type="checkbox"
                          checked={activeMcpServers.some((item) =>
                            item.id === server.id
                          )}
                          disabled={!server.verified || settings.provider === "cli" || /(?:image|imagen)/i.test(settings.model)}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            if (checked && !server.enabled) {
                              onSettingsChange({
                                ...settings,
                                mcpServers: settings.mcpServers.map((item) =>
                                  item.id === server.id
                                    ? { ...item, enabled: true }
                                    : item
                                ),
                              });
                            }
                            setActiveMcpServerNames((names) => {
                              const current = names ?? settings.mcpServers
                                .filter((item) => item.enabled && item.verified)
                                .map((item) => item.name);
                              return checked
                                ? [...new Set([...current, server.name])]
                                : current.filter((name) =>
                                  name !== server.name
                                );
                            });
                          }}
                        />
                        <span>
                          <strong>{server.name}</strong>
                          <small>
                            {!server.verified
                              ? "Test connection in Settings"
                              : server.toolHints.length
                              ? `${server.toolHints.length} tools · ${
                                server.toolHints.slice(0, 3).join(", ")
                              }${server.toolHints.length > 3 ? ", …" : ""}`
                              : "Connected · no tools"}
                          </small>
                        </span>
                      </label>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
          <div className="chat-tool-menu-wrap" ref={toolMenuRef}>
            <button
              type="button"
              className={`chat-clear ${
                settings.fileToolMode !== "all" ||
                  settings.mcpServers.some((server) => !server.enabled)
                  ? "active"
                  : ""
              }`}
              disabled={loading}
              onClick={() => setToolMenuOpen((open) => !open)}
              title="Workspace tools and read-aloud"
            >
              <Database size={15} />
            </button>
            {toolMenuOpen && (
              <div className="chat-tool-menu">
                {(["all", "noSearch", "readOnly", "none"] as FileToolMode[])
                  .map((mode) => (
                    <button
                      type="button"
                      className={settings.fileToolMode === mode
                        ? "selected"
                        : ""}
                      key={mode}
                      onClick={() => {
                        onSettingsChange({
                          ...settings,
                          fileToolMode: mode,
                          enableFileTools: mode !== "none",
                        });
                      }}
                    >
                      {mode === "all"
                        ? "Workspace: all"
                        : mode === "readOnly"
                        ? "Read only / 読み取り専用"
                        : mode === "noSearch"
                        ? "Workspace: no discovery"
                        : "Workspace: off"}
                    </button>
                  ))}
                <div className="chat-tool-menu-heading">
                  {t("speech.readAloud")}
                </div>
                <label className="chat-tool-menu-speech-row">
                  <input
                    type="checkbox"
                    checked={settings.speech.autoReadAloud}
                    onChange={(event) =>
                      onSettingsChange({
                        ...settings,
                        speech: {
                          ...settings.speech,
                          autoReadAloud: event.target.checked,
                        },
                      })}
                  />
                  <span>{t("speech.autoReadAloud")}</span>
                </label>
                {settings.speech.autoReadAloud && (
                  // The pace belongs next to the switch, where the answers are
                  // heard, rather than only in the settings screen.
                  <label className="chat-tool-menu-speech-row">
                    <span>{t("speech.readAloudRate")}</span>
                    <input
                      type="range"
                      min={MIN_READ_ALOUD_RATE}
                      max={MAX_READ_ALOUD_RATE}
                      step={0.1}
                      value={clampReadAloudRate(settings.speech.readAloudRate)}
                      onChange={(event) =>
                        onSettingsChange({
                          ...settings,
                          speech: {
                            ...settings.speech,
                            readAloudRate: Number(event.target.value),
                          },
                        })}
                    />
                    <small>
                      {clampReadAloudRate(settings.speech.readAloudRate)
                        .toFixed(1)}×
                    </small>
                  </label>
                )}
              </div>
            )}
          </div>
          <span>
            {searchChoices.length ? <select className="chat-search-picker" aria-label={t("search.title")}
              disabled={loading}
              value={settings.externalSearch && supportsChatFunctions(settings) ? settings.externalSearch
                : settings.webSearchEnabled && supportsNativeWebSearch(settings) ? "native" : ""}
              onChange={event => {
                const value = event.target.value;
                onSettingsChange({ ...settings, webSearchEnabled: value === "native",
                  externalSearch: value === "tavily" || value === "brave" ? value : "" });
              }}>
              <option value="">{t("search.off")}</option>
              {supportsNativeWebSearch(settings) && <option value="native">{settings.provider === "gemini" || settings.provider === "vertex" ? "Google Search" : t("search.native")}</option>}
              {searchChoices.map(id => <option key={id} value={id} disabled={!supportsChatFunctions(settings) || !searchKey(settings, id)}>
                {searchProviders[id]}{!searchKey(settings, id) ? " · " + t("search.locked") : ""}
              </option>)}
            </select> : <label
              className="chat-web-search-toggle"
              title={supportsNativeWebSearch(settings)
                ? "Use provider-native Web Search"
                : "Web Search is unavailable for this provider endpoint"}
            >
              <input
                type="checkbox"
                checked={settings.webSearchEnabled &&
                  supportsNativeWebSearch(settings)}
                disabled={loading || !supportsNativeWebSearch(settings)}
                onChange={(event) => onSettingsChange({
                  ...settings,
                  webSearchEnabled: event.target.checked, externalSearch: "",
                })}
              />
              Web
            </label>}
          </span>
          <div className="chat-speech-wrap">
            {voiceMode && (
              <span
                className="chat-voice-chip"
                role="status"
                title={`${t("speech.voiceMode")}: ${t("speech.voiceModeHelp")}`}
              >
                <Mic size={10} aria-hidden="true" />
                <span>{t("speech.voiceMode")}</span>
                <button
                  type="button"
                  title={t("speech.voiceModeEnd")}
                  aria-label={t("speech.voiceModeEnd")}
                  onClick={exitVoiceMode}
                >
                  <X size={10} />
                </button>
              </span>
            )}
            {(!input.trim() || speech.listening || speech.busy) && (
              <button
                type="button"
                className={`chat-send chat-speech-button ${
                  speech.listening || speech.busy ? "is-active" : ""
                }`}
                aria-label={speech.busy
                  ? t("speech.cancelLabel")
                  : speech.listening
                  ? t("speech.stopLabel")
                  : t("speech.title")}
                aria-pressed={speech.listening || speech.busy}
                aria-keyshortcuts={settings.speech.shortcut.replace(
                  "Ctrl",
                  "Control",
                ) || undefined}
                title={`${
                  speech.busy
                    ? t("speech.cancelHint")
                    : speech.listening
                    ? t("speech.stopListening")
                    : speech.supported
                    ? t("speech.title")
                    : t("speech.unsupported")
                }${
                  settings.speech.shortcut
                    ? ` (${speechShortcutLabel(settings.speech.shortcut)})`
                    : ""
                }`}
                disabled={loading || !activeSession}
                onClick={toggleSpeech}
              >
                {speech.listening || speech.busy
                  ? <Square size={14} />
                  : <Mic size={15} />}
                {(speech.listening || speech.busy) && (
                  <span>{t("speech.stop")}</span>
                )}
              </button>
            )}
          </div>
          <button
            type="button"
            className="chat-send"
            disabled={!loading && !input.trim() && !attachedFiles.some(file => !file.automatic)}
            onClick={() => {
              if (loading) {
                flushStreamRef.current();
                activeRunControllerRef.current?.abort();
                const activeStreamID = streamRef.current?.streamId;
                streamRef.current = null;
                if (activeStreamID) void cancelChat(activeStreamID);
                if (settings.provider === "cli") void stopCLI();
                setLoading(false);
              } else void send();
            }}
          >
            {loading ? <Square size={14} /> : <Send size={15} />}
          </button>
        </div>
        <div className="chat-model-selector">
          <select
            value={selectedModelOptionKey(settings)}
            disabled={loading || activeChatModelOptions(settings).length === 0}
            onChange={(event) => {
              setToolMenuOpen(false);
              onSettingsChange(
                selectConfiguredModel(settings, event.target.value),
              );
            }}
            title="Model"
          >
            <option value="" disabled>
              {activeChatModelOptions(settings).length
                ? "Select model"
                : "No configured model"}
            </option>
            {activeChatModelOptions(settings).map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
          {settings.provider === "cli" && settings.cliType === "codex" && (
            <select
              value={settings.cliModels.codex}
              disabled={loading}
              onChange={(event) =>
                onSettingsChange({
                  ...settings,
                  cliModels: {
                    ...settings.cliModels,
                    codex: event.target.value,
                  },
                })}
              title="Codex model"
            >
              <option value="">Codex default</option>
              {settings.cliModels.codex && !codexModels.some((model) =>
                model.id === settings.cliModels.codex
              ) && (
                <option value={settings.cliModels.codex}>
                  {settings.cliModels.codex}
                </option>
              )}
              {codexModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.displayName} ({model.id})
                </option>
              ))}
            </select>
          )}
          {openAIReasoningAvailable && (
            <select
              value={settings.openAIReasoningEffort}
              disabled={loading}
              onChange={(event) =>
                onSettingsChange({
                  ...settings,
                  openAIReasoningEffort: event.target
                    .value as OpenAIReasoningEffort,
                })}
              title="OpenAI reasoning effort"
            >
              {([
                "default",
                "none",
                "low",
                "medium",
                "high",
                "xhigh",
                "max",
              ] as OpenAIReasoningEffort[])
                .map((effort) => (
                  <option key={effort} value={effort}>
                    Reasoning: {effort}
                  </option>
                ))}
            </select>
          )}
          {geminiReasoningAvailable && (
            <select
              value={settings.geminiReasoningEffort}
              disabled={loading}
              onChange={(event) =>
                onSettingsChange({
                  ...settings,
                  geminiReasoningEffort: event.target
                    .value as GeminiReasoningEffort,
                })}
              title="Gemini reasoning effort"
            >
              {geminiReasoningOptions.map((effort) => (
                <option key={effort} value={effort}>
                  Reasoning: {effort === "none" ? "none / minimum" : effort}
                </option>
              ))}
            </select>
          )}
          {settings.provider === "cli" && settings.cliType === "codex" && (
            <select
              value={settings.codexReasoningEffort}
              disabled={loading}
              onChange={(event) =>
                onSettingsChange({
                  ...settings,
                  codexReasoningEffort: event.target
                    .value as CodexReasoningEffort,
                })}
              title="Codex reasoning effort"
            >
              {([
                "minimal",
                "low",
                "medium",
                "high",
                "xhigh",
              ] as CodexReasoningEffort[])
                .map((effort) => (
                  <option key={effort} value={effort}>{effort}</option>
                ))}
            </select>
          )}
          <select
            value={settings.selectedRagSetting ?? ""}
            disabled={loading}
            onChange={(event) => onSettingsChange({
              ...settings,
              selectedRagSetting: event.target.value || null,
            })}
            title="RAG"
          >
            <option value="">Search: none</option>
            {Object.keys(settings.ragSettings).map((name) => (
              <option key={name} value={name}>RAG: {name}</option>
            ))}
          </select>
        </div>
      </footer>
      {ontologyDialog}
    </section>
  );
}
