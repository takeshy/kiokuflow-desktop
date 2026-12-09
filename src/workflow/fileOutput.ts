interface WorkflowFile {
  path?: string;
  basename?: string;
  extension?: string;
  mimeType?: string;
  contentType?: string;
  data: string;
}

// A workflow variable can contain one file, a list from an MCP node, or legacy plain text.
export function workflowFiles(raw: string): WorkflowFile[] {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return [{ data: raw }]; }
  const isFile = (item: unknown): item is WorkflowFile =>
    !!item && typeof item === "object" && typeof (item as WorkflowFile).data === "string";
  if (Array.isArray(parsed) && parsed.every(isFile)) return parsed;
  return isFile(parsed) ? [parsed] : [{ data: raw }];
}

export function workflowSaveTargets(files: WorkflowFile[], destination: string) {
  const directory = /[\\/]$/.test(destination);
  if (files.length > 1 && !directory) throw new Error("Use a directory ending in / to save multiple files.");
  const seen = new Set<string>();
  return files.map(file => {
    let path = destination || file.path;
    if (!path) throw new Error("file-save node is missing path.");
    if (directory) {
      const name = (file.basename || file.path || "").split(/[\\/]/).pop();
      if (!name || name === "." || name === ".." || /[:\x00-\x1f]/.test(name)) throw new Error("Invalid output filename.");
      path += name;
    }
    if (!/\.[^/\\]+$/.test(path) && file.extension) {
      if (!/^[a-z0-9_-]+$/i.test(file.extension)) throw new Error("Invalid output file extension.");
      path += "." + file.extension;
    }
    if (seen.has(path.toLowerCase())) throw new Error(`Duplicate output path: ${path}`);
    seen.add(path.toLowerCase());
    return { path, file };
  });
}
