import type { DashboardWidget } from "./types";
import { isBinaryDocumentFileName } from "./documentKind";
import { type FileRef, fileRefBackendPath, fileRefFromBackendPath, isFileRef } from "../lib/fileRef";

/** Files and Workspace can point to the same directory. Serialize writes to their common target. */
export function fileWidgetWriteKey(file: FileRef, workspaceDir: string, filesDir: string): string {
  const root = file.scope === "workspace" ? workspaceDir : filesDir;
  const relative = file.path.replaceAll("\\", "/").split("/").reduce<string[]>((parts, part) => {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
    return parts;
  }, []).join("/");
  if (!root) return fileRefBackendPath({ ...file, path: relative });
  const path = root.replaceAll("\\", "/").replace(/\/+$/, "") + "/" + relative;
  return /^(?:[a-z]:\/|\/\/)/i.test(path) ? path.toLowerCase() : path;
}

/** Publish one edit to the open views of this file, keeping each view's own settings. */
export function applyFileWidgetEdit(
  widgets: DashboardWidget[], edited: DashboardWidget, fileKey: string, workspaceDir: string, filesDir: string,
): DashboardWidget[] {
  return widgets.map(widget => {
    if (widget.id === edited.id) return edited;
    const { file, content, encrypted, contentRevision } = widget.config;
    if ((widget.type !== "file" && widget.type !== "markdown") || !isFileRef(file) ||
        file.scope === "absolute" || (encrypted === true) !== (edited.config.encrypted === true) ||
        (encrypted === true && typeof widget.config.encryptedSourceContent !== "string") ||
        content === edited.config.content || fileWidgetWriteKey(file, workspaceDir, filesDir) !== fileKey) return widget;
    return {
      ...widget,
      config: {
        ...widget.config,
        content: edited.config.content,
        contentRevision: (typeof contentRevision === "number" ? contentRevision : 0) + 1,
      },
    };
  });
}

export function normalizeFileWidgetConfig(config: Record<string, unknown>) {
  const { path, filePath, ...stored } = config;
  const legacyPath = typeof filePath === "string" && filePath.trim()
    ? filePath : typeof path === "string" ? path.trim() : "";
  if (!isFileRef(stored.file) && legacyPath) {
    stored.file = fileRefFromBackendPath(legacyPath);
  }
  return stored;
}

export function persistedFileWidgetConfig(config: Record<string, unknown>) {
  const stored = normalizeFileWidgetConfig(config);
  // An unbound text widget has no other place to save its draft.
  if ((isFileRef(stored.file) && stored.file.path) || stored.encrypted ||
      (typeof stored.fileName === "string" && isBinaryDocumentFileName(stored.fileName))) {
    delete stored.fileName;
    delete stored.content;
  }
  return stored;
}

/**
 * File-widget state also contains preview data and view settings. Only a real
 * edit to a text document may be written through the text-file API.
 */
export function shouldPersistFileWidgetText(
  fileName: string,
  previousContent: string,
  requestedContent: unknown,
): requestedContent is string {
  return typeof requestedContent === "string" &&
    requestedContent !== previousContent &&
    !isBinaryDocumentFileName(fileName);
}
