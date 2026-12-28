import { fileRefFromBackendPath } from "./fileRef";
import { applyPendingFileAction, type PendingFileAction } from "./wailsBackend";

// Only send paths after the write succeeds. The tree can distinguish new files
// from updates using its previous snapshot, without reading file contents.
export function refreshWorkspaceTree(writtenPaths: string[]) {
  window.dispatchEvent(new CustomEvent("llm-hub:file-tree-refresh", {
    detail: { writtenPaths },
  }));
}

export async function applyFileActionAndRefresh(action: PendingFileAction) {
  await applyPendingFileAction(action);
  const file = fileRefFromBackendPath(action.path);
  refreshWorkspaceTree(action.kind === "write" && file.scope === "workspace" ? [file.path] : []);
}
