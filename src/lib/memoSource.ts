import { fileRef, explicitFileRefFromBackendPath, type FileRef } from "./fileRef";

// Older memo sidecars stored just the relative path for both storage roots.
// Preserve the Files lookup when configured, then try the active Workspace.
export function memoSourceCandidates(source: string, hasFilesDirectory: boolean): FileRef[] {
  const ref = explicitFileRefFromBackendPath(source);
  if (ref) return [ref];
  const workspace = fileRef("workspace", source);
  return hasFilesDirectory ? [fileRef("files", source), workspace] : [workspace];
}
