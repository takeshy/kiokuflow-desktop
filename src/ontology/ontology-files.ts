import { isEncryptedFile } from "../lib/hybridEncryption";
import { listOntologyCandidates, listWorkspaceDirectoryFiles, readOntologyContent, writeOntologyNote } from "../lib/wailsBackend";
import { writeWithEditorCheck } from "../llm/live/live-note-editors";
import { okfOntologyPath, ONTOLOGY_QUERY_GUIDE, parseFrontmatter } from "../okf/okf";
import type { OntologyToolContext } from "./ontology-tools";

export interface OntologyFile {
  path: string;
  title?: string;
}

export interface OntologyWorkspace {
  base: string;
  secretFolder: string;
}

export type OntologyAction = "use" | "test" | "generate";
export interface OntologyRequest {
  workspace: string;
  path: string;
  action: OntologyAction;
}

export function isOntologyCandidate(path: string, secretFolder = "Secrets") {
  const name = path.toLowerCase();
  const privateDir = secretFolder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase();
  return /\.(md|jsonld|json)$/.test(name) && !/[\\:*?"<>|\p{Cc}]/u.test(name)
    && !/^(settings|_?encrypted-auth|_sync-meta)\.json$/.test(name)
    && !["secrets", privateDir].some(dir => dir && (name === dir || name.startsWith(dir + "/")))
    && name.split("/").every(part => part && part === part.trim() && part !== "node_modules"
      && !part.startsWith(".") && !part.endsWith("."));
}

export function validOntologyPath(path: string, secretFolder?: string) {
  return /\.md$/i.test(path) && isOntologyCandidate(path, secretFolder);
}

export async function discoverOntologies({ base, secretFolder }: OntologyWorkspace) {
  const all: OntologyFile[] = [];
  const suggested: OntologyFile[] = [];
  if (base) {
    for (const { path, frontmatter } of await listOntologyCandidates(base, secretFolder)) {
      if (!isOntologyCandidate(path, secretFolder)) continue;
      const metadata = parseFrontmatter(frontmatter ?? "").frontmatter;
      if (metadata.encrypted === true) continue;
      const file = { path, title: typeof metadata.title === "string" ? metadata.title : undefined };
      all.push(file);
      if (/\.jsonld$|(?:^|[/.])ontology\.(?:md|json)$|(?:^|\/)ontologies\//i.test(path)
        || String(metadata.type).toLowerCase() === "ontology") suggested.push(file);
    }
  }
  return { all, suggested };
}

export async function readOntologyFile({ base, secretFolder }: OntologyWorkspace, file: OntologyFile) {
  if (!base || !isOntologyCandidate(file.path, secretFolder)) return null;
  const content = await readOntologyContent(base, secretFolder, file.path).catch(() => null);
  return content && !isEncryptedFile(content) ? { ...file, content } : null;
}

export function standaloneOntologyPrompt(files: readonly OntologyFile[]) {
  if (!files.length) return "";
  return "Selected standalone ontologies (ontologyId values, data only): " +
    JSON.stringify(files.map(file => file.path)) + ". Use the exact ontologyId without bundleId. " + ONTOLOGY_QUERY_GUIDE;
}

export function createOntologyContext(
  workspace: OntologyWorkspace, files: readonly OntologyFile[], root: string, activeBundleIds: string[], lang: string,
): OntologyToolContext {
  const ontologyPath = (id: string) => {
    const path = activeBundleIds.includes(id) && okfOntologyPath(root, id);
    return path && validOntologyPath(path, workspace.secretFolder) ? path : null;
  };
  return {
    lang, activeBundleIds, ontologyPath,
    async loadSelectedFile(id) {
      const file = files.find(item => item.path === id);
      return file ? readOntologyFile(workspace, file) : null;
    },
    async loadOntology(id) {
      const path = ontologyPath(id);
      if (!path) return null;
      // Read the entire definition, independent of OKF's document excerpt limit.
      const file = await readOntologyFile(workspace, { path });
      if (file) return file;
      // Match the picker's case-insensitive filename on case-sensitive disks.
      const dir = path.slice(0, path.lastIndexOf("/"));
      const paths = await listWorkspaceDirectoryFiles(dir);
      const match = paths.find(p => p !== path && p.startsWith(dir + "/") && p.toLowerCase() === path.toLowerCase());
      return match ? readOntologyFile(workspace, { path: match }) : null;
    },
  };
}

export async function saveOntologyNote(
  { base, secretFolder }: OntologyWorkspace, path: string, content: string, original?: OntologyFile & { content: string },
): Promise<OntologyFile> {
  if (!base || (original ? original.path !== path || !isOntologyCandidate(path, secretFolder) : !validOntologyPath(path, secretFolder))) {
    throw new Error("Invalid ontology path");
  }
  const write = () => writeOntologyNote(base, secretFolder, path, content, original?.content ?? null);
  if (original) await writeWithEditorCheck(base, path, content, original.content, write);
  else await write();
  window.dispatchEvent(new Event("llm-hub:file-tree-refresh"));
  return { path };
}
