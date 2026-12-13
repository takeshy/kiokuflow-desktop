import { listWorkspaceTree, listFileTree, getDirectoryBase, getWorkspaceState, replaceWikiNote, type FileTreeNode } from "./wailsBackend";
import { readFileRef, renameFileRef, fileRef, type FileRef } from "./fileRef";
import { isEncryptedFile } from "./hybridEncryption";
import { writeWithEditorCheck } from "../llm/live/live-note-editors";
import { wikiLinkRewriter } from "./wikiRename";
import { resolveWikiTarget, wikiSpec, wikiEmbedPathCandidates, type WikiFile } from "./wikiLinks";

export function wikiFiles(nodes: FileTreeNode[]): WikiFile[] {
  return nodes.flatMap(node => node.isDir ? wikiFiles(node.children ?? [])
    : [{ id: node.path, path: node.path, name: node.name }]);
}

export async function listWikiFiles(scope: FileRef["scope"]) {
  if (scope === "absolute") return [];
  return wikiFiles(await (scope === "workspace" ? listWorkspaceTree() : listFileTree()));
}

// A burst of embeds in a Timeline shares one lookup. Do not retain an index
// across edits, workspace switches or later navigation.
const pending = new Map<string, Promise<WikiFile[]>>();
export async function wikiCandidates(scope: FileRef["scope"], dir: string, src: string) {
  const fallback = wikiEmbedPathCandidates(dir, src);
  if (scope === "absolute") return fallback;
  let request = pending.get(scope);
  if (!request) {
    request = listWikiFiles(scope).finally(() => pending.delete(scope));
    pending.set(scope, request);
  }
  const files = await request.catch(() => []);
  const target = wikiSpec(src).split("|")[0];
  const match = resolveWikiTarget(files, target);
  if (match === null) return [];
  if (match) return [match.path];
  // A relative attachment can be stored beside a nested note.
  if (dir && target.includes("/")) {
    const relative = resolveWikiTarget(files, dir + "/" + target);
    if (relative === null) return [];
    if (relative) return [relative.path];
  }
  return fallback;
}

async function currentRoot(scope: FileRef["scope"]) {
  if (scope === "files") return getDirectoryBase();
  const state = await getWorkspaceState();
  return state.workspaces.find(w => w.id === state.activeWorkspaceId)?.path;
}

export interface TreeRename {
  from: FileRef;
  to: FileRef;
  release: Array<(moved: boolean) => void>;
}

export function remapTreePath(path: string, from: string, to: string) {
  return path === from || path.startsWith(from + "/") ? to + path.slice(from.length) : path;
}

export async function renameWithWikiLinks(from: FileRef, to: FileRef, skippedMessage: string, busyMessage: string) {
  if (from.scope === "absolute" || from.scope !== to.scope) throw new Error("Invalid tree rename");
  const scope = from.scope;
  const base = await currentRoot(scope);
  const files = await listWikiFiles(scope);
  if (!base || base !== await currentRoot(scope)) throw new Error("Folder changed");
  const renamed = new Map<string, string>();
  for (const { path } of files) {
    const next = remapTreePath(path, from.path, to.path);
    if (path !== next) renamed.set(path, next);
  }
  const detail: TreeRename = { from, to, release: [] };
  let moved = false;
  try {
    if (!window.dispatchEvent(new CustomEvent("kiokuflow:tree-rename", { detail, cancelable: true }))) {
      throw new Error(busyMessage);
    }
    await renameFileRef(from, to);
    moved = true;
  } finally {
    for (const finish of detail.release) finish(moved);
  }
  if (!renamed.size) return;

  const rewrite = wikiLinkRewriter(files, renamed);
  const skipped: string[] = [];
  const notes = files.map(file => renamed.get(file.id) ?? file.path)
    .filter(path => /\.(md|markdown)$/i.test(path) && !/^(KiokuFlow|GemiHub)\/conflict-backups\//i.test(path));
  for (let i = 0; i < notes.length; i += 8) {
    if (base !== await currentRoot(scope)) {
      skipped.push(...notes.slice(i));
      break;
    }
    await Promise.all(notes.slice(i, i + 8).map(async path => {
      try {
        const before = (await readFileRef(fileRef(scope, path)))?.content;
        if (!before?.includes("[[") || isEncryptedFile(before)) return;
        const after = rewrite(before);
        if (before === after) return;
        await writeWithEditorCheck(base, path, after, before, () =>
          replaceWikiNote(scope, base, path, before, after));
      } catch {
        skipped.push(path);
      }
    }));
  }
  window.dispatchEvent(new Event("kiokuflow:wiki-changed"));
  if (skipped.length) alert([skippedMessage, ...skipped].join("\n"));
}
