import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/context";
import { listWorkspaceDirectoryEntries } from "../lib/wailsBackend";
import {
  readOntologyFile, type OntologyFile, type OntologyAction, type OntologyWorkspace,
} from "./ontology-files";

const OntologyDialog = lazy(() => import("./OntologyDialog"));

export interface OntologyPanelState {
  file?: OntologyFile;
  content?: string;
  suggestedPath?: string;
}

export interface OntologyChat {
  files: OntologyFile[];
  active?: OntologyFile;
  workspace: OntologyWorkspace;
  error: string;
  select(file: OntologyFile): void;
  remove(file: OntologyFile): void;
  inspect(file: OntologyFile, action?: OntologyAction): Promise<void>;
  create(content?: string, suggestedPath?: string): void;
  draft(source?: { path: string; content: string }): void;
  openFile(file: OntologyFile): void;
}

export function useOntologyChat(
  workspace: OntologyWorkspace,
  session: string,
  active: OntologyFile | undefined,
  draft: OntologyChat["draft"],
  openFile: OntologyChat["openFile"],
) {
  const { t } = useI18n();
  const [files, setFiles] = useState<OntologyFile[]>([]);
  const [panel, setPanel] = useState<OntologyPanelState>();
  const [error, setError] = useState("");
  const generation = useRef(0);
  const clear = useCallback(() => {
    generation.current++;
    setFiles([]);
    setPanel(undefined);
    setError("");
  }, []);
  useEffect(clear, [clear, session, workspace.base, workspace.secretFolder]);

  useEffect(() => {
    if (!files.length) return;
    const refresh = async () => {
      const current = generation.current;
      const entries = await listWorkspaceDirectoryEntries(".").catch(() => null);
      if (!entries || current !== generation.current) return;
      const paths = new Set(entries.map(entry => entry.path));
      setFiles(selected => selected.filter(file => paths.has(file.path)));
    };
    window.addEventListener("llm-hub:file-tree-refresh", refresh);
    return () => window.removeEventListener("llm-hub:file-tree-refresh", refresh);
  }, [files.length]);

  const current = generation.current;
  function select({ path, title }: OntologyFile, scope = current) {
    if (scope !== generation.current) return;
    setFiles(prev => prev.some(f => f.path === path) ? prev : [...prev, { path, title }]);
    setError("");
  }

  const chat: OntologyChat = {
    files, active, workspace, error, select, draft, openFile,
    remove: file => setFiles(prev => prev.filter(f => f.path !== file.path)),
    async inspect(file, action = "test") {
      const scope = generation.current;
      setError("");
      try {
        const note = await readOntologyFile(workspace, file);
        if (scope !== generation.current) return;
        if (!note) return setError(t("ontology.error"));
        if (action === "generate") return draft(note);
        if (action === "use") {
          const { validateOntology } = await import("onto-ts");
          if (scope !== generation.current) return;
          if (validateOntology(note.content).ok) return select(file, scope);
        }
        setPanel({ file, content: note.content });
      } catch {
        if (scope === generation.current) setError(t("ontology.error"));
      }
    },
    create(content, suggestedPath) {
      if (current !== generation.current) return;
      setError("");
      setPanel({ content, suggestedPath });
    },
  };
  const dialog = panel && (
    <Suspense fallback={<div role="status">{t("ontology.busy")}</div>}>
      <OntologyDialog chat={chat} {...panel} close={() => setPanel(undefined)} />
    </Suspense>
  );
  return { chat, clear, dialog };
}
