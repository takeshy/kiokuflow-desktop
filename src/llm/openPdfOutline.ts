import type { PDFDocumentProxy } from "pdfjs-dist";
import type { ChatToolDefinition } from "../lib/wailsBackend";

export const pdfOutlineTool: ChatToolDefinition = {
  name: "read_pdf_outline",
  description: "Locate a named section in the referenced open Workspace PDF. Returns bookmark titles, nesting depth and 1-based page numbers. Read the actual pages with read_file. If bookmarks are missing, inspect the contents page or successive page ranges.",
  parameters: {
    type: "object",
    properties: {
      startBookmark: { type: "integer", description: "First bookmark to return (1-based). Use nextBookmark to continue." },
    },
  },
};

const openDocuments = new Map<string, Set<PDFDocumentProxy>>();

export function registerWorkspacePdf(path: string, doc: PDFDocumentProxy) {
  const documents = openDocuments.get(path) ?? new Set<PDFDocumentProxy>();
  documents.add(doc);
  openDocuments.set(path, documents);
  return () => {
    documents.delete(doc);
    if (!documents.size) openDocuments.delete(path);
  };
}

export function openWorkspacePdf(path: string) {
  return openDocuments.get(path)?.values().next().value;
}

export async function pdfOutline(doc: PDFDocumentProxy, startBookmark: unknown = 1) {
  if (typeof startBookmark !== "number" || !Number.isSafeInteger(startBookmark) || startBookmark < 1) {
    return { error: "startBookmark must be a positive integer." };
  }
  const stack = [{ items: await doc.getOutline() ?? [], index: 0 }];
  const outline: { title: string; depth: number; page?: number; titleTruncated?: boolean }[] = [];
  const result = { totalPages: doc.numPages, outline };
  const encoder = new TextEncoder();
  let bookmark = 0;
  // Reserve room for the enclosing JSON object and continuation fields.
  let remaining = 8192 - 128;
  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (frame.index === frame.items.length) {
      stack.pop();
      continue;
    }
    const item = frame.items[frame.index++];
    const depth = stack.length - 1;
    if (item.items.length) stack.push({ items: item.items, index: 0 });
    if (++bookmark < startBookmark) continue;

    let index: number | undefined;
    try {
      const dest = typeof item.dest === "string" ? await doc.getDestination(item.dest) : item.dest;
      const target = dest?.[0];
      if (typeof target === "number") index = target;
      else if (target) index = await doc.getPageIndex(target);
    } catch {
      // A bookmark without a valid destination can still contain useful children.
    }
    const page = index != null && Number.isInteger(index) && index >= 0 && index < doc.numPages ? index + 1 : undefined;
    const clipped = item.title.length > 256;
    const title = clipped ? item.title.slice(0, 256).replace(/[\uD800-\uDBFF]$/, "") : item.title;
    const entry = { title, depth, page, ...(clipped && { titleTruncated: true }) };
    const size = encoder.encode(JSON.stringify(entry)).length + 1;
    if (size > remaining) return { ...result, truncated: true, nextBookmark: bookmark };
    remaining -= size;
    outline.push(entry);
  }
  return result;
}
