import { refreshWorkspaceTree } from "../../lib/fileTreeEvents";
import {
  getWorkspaceState,
  readLiveWorkspaceTool, writeLiveNote,
  searchRAG,
} from "../../lib/wailsBackend";
import { writeWithEditorCheck } from "./live-note-editors";
import { fileRefFromBackendPath, type FileRef } from "../../lib/fileRef";
import { isEncryptedFile } from "../../lib/hybridEncryption";
import {
  MAX_DYNAMIC_RAG_RESULTS,
  RAG_SEARCH_TOOL_NAME,
  chatRagWarnings,
} from "../chatRagTool";
import { resolveRAGSetting, type ChatSettings } from "../settings";
import { isLiveWrite, type LiveToolCall } from "./live-tool-definitions";

export type LiveWriteReview = {
  path: string;
  before: string;
  after: string;
};

export type Approval = "review" | "file" | "folder" | "all";

export function autoApproved(mode: Approval, target: string, path: string) {
  if (mode === "all") return true;
  if (mode === "file") return !!target && path === target;
  const folder = target.slice(0, target.lastIndexOf("/") + 1);
  return mode === "folder" && !!folder && path.startsWith(folder);
}

interface WorkspaceOptions {
  workspace: string;
  review?: (change: LiveWriteReview, signal: AbortSignal) => Promise<boolean | string>;
  settings: ChatSettings;
  ragName: string;
  currentFile: () => { path: string; content: string; file?: FileRef } | null;
}

async function checkWorkspace(workspace: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const state = await getWorkspaceState();
  signal.throwIfAborted();
  if (
    !workspace ||
    !state.workspaces.some(
      ({ id, path }) => id === state.activeWorkspaceId && path === workspace,
    )
  ) {
    throw new Error("The active Workspace has changed.");
  }
}

export function createLiveWorkspaceRunner({
  workspace,
  settings,
  ragName,
  currentFile, review,
}: WorkspaceOptions) {
  return async ({ name, args }: LiveToolCall, signal: AbortSignal) => {
    await checkWorkspace(workspace, signal);
    if (name === "read_current_file") {
      const file = currentFile();
      const ref = file && (file.file ?? fileRefFromBackendPath(file.path));
      if (!file || ref?.scope !== "workspace" || isEncryptedFile(file.content)) {
        throw new Error("No readable Workspace file is open.");
      }
      return {
        path: ref.path,
        content: file.content.slice(0, 32_000),
        truncated: file.content.length > 32_000,
      };
    }
    if (isLiveWrite(name)) {
      if (!review || !["all", "noSearch"].includes(settings.fileToolMode)) throw new Error("Live writing is disabled.");
      const file = currentFile();
      const ref = file && (file.file ?? fileRefFromBackendPath(file.path));
      const active = ref?.scope === "workspace" ? ref.path : "";
      const updating = name !== "create_note";
      const requested = args.path === undefined && updating ? active : args.path;
      if (typeof requested !== "string" || !requested.trim() || /[:\\\x00-\x1f]/.test(requested) ||
        requested.split("/").some(part => !part.trim() || part !== part.trim() || part.startsWith("."))) throw new Error("Use a relative Workspace note path.");
      const path = /\.[^/]+$/.test(requested) ? requested : requested + ".md";
      if (!/\.md$/i.test(path) || typeof args.content !== "string" || (name !== "edit_note" && !args.content.trim())) {
        throw new Error("A Markdown note and content are required.");
      }
      const original = updating ? await readLiveWorkspaceTool(workspace, "read_file", { path }) : { content: "" };
      if (!original || typeof original !== "object" || !("content" in original) ||
        typeof original.content !== "string" || isEncryptedFile(original.content)) throw new Error("No editable Markdown note.");
      const before = original.content;
      if (updating && path === active && file?.content !== before) throw new Error("Save the open note before editing.");
      const separator = before && !before.endsWith("\n") && !args.content.startsWith("\n") ? "\n" : "";
      let after = before + separator + args.content;
      if (name === "edit_note") {
        const old = args.oldText;
        if (typeof old !== "string" || !old.trim() || !before.includes(old) || before.indexOf(old) !== before.lastIndexOf(old)) {
          throw new Error("Provide an exact passage that occurs once in this note.");
        }
        const replacement = args.content;
        after = before.replace(old, () => replacement);
      }
      const payload = name === "edit_note" ? after : args.content;
      if (!payload.trim() || new TextEncoder().encode(payload).length > 128000) throw new Error("Provide nonempty text up to 128 KB.");
      signal.throwIfAborted();
      const decision = await review({ path, before, after }, signal);
      if (typeof decision === "string") return { saved: false, path, additionalRequest: decision };
      if (!decision) return { saved: false, path, cancelled: true };
      await checkWorkspace(workspace, signal);
      const saved = await writeWithEditorCheck(workspace, path, after, updating ? before : null, expected => {
        signal.throwIfAborted();
        return writeLiveNote(workspace, name, path, payload, expected);
      });
      refreshWorkspaceTree(updating ? [] : [saved]);
      return { success: true, path: saved };
    }
    if (name === RAG_SEARCH_TOOL_NAME) {
      const query =
        typeof args.query === "string" ? args.query.trim().slice(0, 2000) : "";
      const setting = settings.ragSettings[ragName];
      if (!setting || !query)
        throw new Error("Select a RAG index and provide a search query.");
      const results = await searchRAG(ragName, query, {
        ...resolveRAGSetting(settings, setting),
        topK: Math.min(setting.topK, MAX_DYNAMIC_RAG_RESULTS),
      });
      await checkWorkspace(workspace, signal);
      return {
        results: results.map(({ filePath, pageLabel, text, warnings }) => ({
          filePath,
          pageLabel,
          text: text.slice(0, 5000),
          warnings: chatRagWarnings(warnings ?? []),
        })),
      };
    }
    const result = await readLiveWorkspaceTool(workspace, name, args);
    signal.throwIfAborted();
    return result;
  };
}
