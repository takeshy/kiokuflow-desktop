import {
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  Copy,
  File,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderInput,
  FolderSearch,
  GitCompareArrows,
  History,
  LockKeyhole,
  Pencil,
  RefreshCw,
  RotateCcw,
  ArchiveRestore,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { MoveToFolderDialog } from "./MoveToFolderDialog";
import { EncryptedFileModal } from "./EncryptedFileModal";
import { renameWithWikiLinks, wikiFiles } from "../lib/wikiTree";
import { wikiEmbeds } from "../lib/wikiLinks";
import { useI18n } from "../i18n/context";
import { encryptWorkspaceFile } from "../lib/fileEncryption";
import { isEncryptedFile } from "../lib/hybridEncryption";
import { isOntologyCandidate, type OntologyAction } from "../ontology/ontology-files";
import {
  absoluteFilesPath,
  defaultCreateDirectory,
  canMoveWorkspacePath,
  filesystemParentPath,
  findTreeNode,
  newWorkspaceFolders,
  treeMoveIssue,
  treeTrashTargets,
  type FileTreeScope,
  focusedExternalTree,
  isProtectedWorkspaceRoot,
  workspaceMoveTarget,
} from "../lib/fileTreePaths";
import {
  AUTO_SCROLL_DELAY_MS,
  type AutoScrollBounds,
  treeAutoScrollDelta,
} from "../lib/treeAutoScroll";
import {
  createDirectoryRef,
  duplicateFileRef,
  type FileRef,
  fileRef,
  fileRefBackendPath,
  fileRefFromBackendPath,
  openContainingFolderRef,
  readFileRef,
  trashFileRef,
  writeFileRef,
} from "../lib/fileRef";
import { dashboardPluginWidgetForPath } from "../dashboard/widgetRegistry";
import {
  type MemoPathMove,
  relocatedMemoSource,
  relocateWorkspaceMemos,
} from "../lib/memoRelocation";
import {
  copyPathIntoWorkspace,
  createDirectory,
  duplicateFile,
  type FileSearchResult,
  type FileTreeNode,
  inspectLocalPath,
  listFileTree,
  listTrash,
  listWorkspaceTree,
  moveLocalPathIntoWorkspace,
  movePathIntoWorkspace,
  onWailsFileDrop,
  openContainingFolder,
  readFile,
  renameFile,
  restoreTrash,
  searchWorkspaceFiles,
  setDirectoryBase,
  type TrashEntry,
  trashFile,
  writeFile,
} from "../lib/wailsBackend";
import {
  type FileTreeDecoration,
  fileTreeDecorationFor,
} from "../plugins/fileTreeExtensions";
import { fileTreeContextMenuItemsFor } from "../plugins/fileActions";

type TreeMode = FileTreeScope;

function parentPath(path: string): string {
  const index = path.lastIndexOf("/");
  return index < 0 ? "" : path.slice(0, index);
}

function joinPath(parent: string, name: string): string {
  return parent ? `${parent}/${name}` : name;
}

function normalizedFsPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "").toLocaleLowerCase();
}

function isSameOrNestedPath(path: string, base: string): boolean {
  const candidate = normalizedFsPath(path);
  const root = normalizedFsPath(base);
  return !!candidate && !!root &&
    (candidate === root || candidate.startsWith(`${root}/`));
}

function visibleTree(nodes: FileTreeNode[], query: string): FileTreeNode[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return nodes;
  return nodes.flatMap((node) => {
    const children = visibleTree(node.children ?? [], query);
    if (node.name.toLowerCase().includes(normalized) || children.length) {
      return [{ ...node, children }];
    }
    return [];
  });
}

function treeFilePaths(nodes: FileTreeNode[], expanded: Set<string>, scope: TreeMode = "files"): string[] {
  return nodes.flatMap((node) =>
    node.isDir
      ? expanded.has(`${scope}:${node.path}`)
        ? treeFilePaths(node.children ?? [], expanded, scope)
        : []
      : [node.path]
  );
}

function decorationKey(scope: TreeMode, path: string): string {
  return `${scope}:${path}`;
}

function treeDecorationTargets(
  nodes: FileTreeNode[],
  scope: TreeMode,
): Array<{ scope: TreeMode; path: string; isDirectory: boolean }> {
  return nodes.flatMap((node) => [{
    scope,
    path: node.path,
    isDirectory: node.isDir,
  }, ...treeDecorationTargets(node.children ?? [], scope)]);
}

function TreeRow({
  node,
  depth,
  expanded,
  onToggle,
  onOpen,
  onCreateFile,
  onMutated,
  onContextMenu,
  onDragExternal,
  onDropExternal,
  externalSelection,
  workspaceSelection,
  selectedDirectory,
  selectedPath,
  onFileClick,
  onPointerDragStart,
  shouldSuppressClick,
  externalDropTarget,
  isTreeRoot = false,
  scope,
  decorations,
}: {
  node: FileTreeNode;
  depth: number;
  expanded: Set<string>;
  onToggle: (path: string) => void;
  onOpen: (file: FileRef) => void;
  onCreateFile: (directory: string) => void;
  onMutated: () => void;
  onContextMenu: (node: FileTreeNode, file: FileRef, event: MouseEvent) => void;
  onDragExternal?: (node: FileTreeNode, file: FileRef | null) => void;
  onDropExternal?: (directory: string, fallbackPayload?: string) => void;
  externalSelection?: Set<string>;
  workspaceSelection?: Set<string>;
  selectedDirectory?: FileRef | null;
  selectedPath?: string | null;
  onFileClick?: (
    node: FileTreeNode,
    file: FileRef,
    event: MouseEvent,
  ) => void;
  onPointerDragStart?: (
    node: FileTreeNode,
    file: FileRef,
    event: ReactPointerEvent<HTMLDivElement>,
  ) => void;
  shouldSuppressClick?: () => boolean;
  externalDropTarget?: string | null;
  isTreeRoot?: boolean;
  scope: TreeMode;
  decorations: ReadonlyMap<string, FileTreeDecoration>;
}) {
  const { t: tr } = useI18n();
  const expansionKey = `${scope}:${node.path}`;
  const isOpen = expanded.has(expansionKey);
  const protectedWorkspaceRoot =
    (scope === "workspace" && isProtectedWorkspaceRoot(node, depth)) ||
    isTreeRoot;
  const ref = (path: string) => fileRef(scope, path);
  const mutate = async (kind: "file" | "folder" | "rename" | "delete") => {
    try {
      if (kind === "file") {
        onCreateFile(node.isDir ? node.path : parentPath(node.path));
        return;
      } else if (kind === "folder") {
        const name = prompt("New folder name")?.trim();
        if (name) {
          await createDirectoryRef(ref(
            joinPath(node.isDir ? node.path : parentPath(node.path), name),
          ));
        }
      } else if (kind === "rename") {
        const nextName = prompt("Rename", node.name)?.trim();
        if (nextName && nextName !== node.name) {
          await renameWithWikiLinks(
            ref(node.path), ref(joinPath(parentPath(node.path), nextName)),
            tr("wiki.skipped"), tr("wiki.busy"),
          );
        }
      } else if (confirm(`Move ${node.path} to Trash?`)) {
        await trashFileRef(ref(node.path));
      }
      onMutated();
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <>
      <div
        className={`file-tree-row ${scope === "files" ? "external" : ""} ${
          scope === "files"
            ? externalSelection?.has(node.path) ? "selected" : ""
            : workspaceSelection?.has(node.path) || (!node.isDir && selectedPath === node.path)
            ? "selected"
            : ""
        } ${node.isDir && selectedDirectory?.scope === scope && selectedDirectory.path === node.path ? "selected" : ""} ${
          scope === "workspace" && node.isDir &&
            externalDropTarget === node.path
            ? "external-drop-target"
            : ""
        }`}
        data-workspace-drop={scope === "workspace" && node.isDir
          ? node.path
          : undefined}
        style={{ paddingLeft: 8 + depth * 14 }}
        draggable={false}
        onPointerDown={(event) => {
          if (
            !protectedWorkspaceRoot &&
            !event.currentTarget.querySelector(".file-tree-row-actions")
              ?.contains(event.target as Node)
          ) {
            onPointerDragStart?.(
              node,
              ref(node.path),
              event,
            );
          }
        }}
        onDragStart={(event) => {
          const file = ref(node.path);
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", file.path);
          event.dataTransfer.setData(
            "application/x-gemihub-tree-item",
            JSON.stringify({ file, name: node.name, isDir: node.isDir }),
          );
          onDragExternal?.(node, file);
        }}
        onDragEnd={() => {
          window.setTimeout(() => onDragExternal?.(node, null), 120);
        }}
        onDragOver={(event) => {
          if (scope === "workspace" && node.isDir && onDropExternal) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
          }
        }}
        onDrop={(event) => {
          if (scope === "workspace" && node.isDir && onDropExternal) {
            event.preventDefault();
            const payload = event.dataTransfer.getData(
              "application/x-gemihub-tree-item",
            );
            // Explorer drops need to keep bubbling to Wails, which resolves
            // native File objects to absolute filesystem paths on Windows.
            if (!payload) return;
            event.stopPropagation();
            onDropExternal(
              node.path,
              payload,
            );
          }
        }}
        onContextMenu={(event) => {
          onContextMenu(node, ref(node.path), event);
        }}
      >
        <button
          type="button"
          draggable={false}
          className="file-tree-entry"
          onClick={(event) => {
            if (shouldSuppressClick?.()) return;
            node.isDir
              ? onToggle(node.path)
              : onFileClick
              ? onFileClick(node, ref(node.path), event)
              : onOpen(ref(node.path));
          }}
          title={node.path}
        >
          <span className="file-tree-chevron">
            {node.isDir
              ? (isOpen
                ? <ChevronDown size={14} />
                : <ChevronRight size={14} />)
              : null}
          </span>
          {node.isDir
            ? (isOpen ? <FolderOpen size={15} /> : <Folder size={15} />)
            : <File size={15} />}
          <span className="file-tree-entry-name">{node.name}</span>
          {decorations.get(decorationKey(scope, node.path)) && (
            <span
              className="file-tree-decoration-dot"
              style={{
                backgroundColor: decorations.get(
                  decorationKey(scope, node.path),
                )?.color || "var(--accent)",
              }}
              title={decorations.get(decorationKey(scope, node.path))?.title}
              aria-label={decorations.get(decorationKey(scope, node.path))
                ?.title}
            />
          )}
        </button>
        <div className="file-tree-row-actions">
          {node.isDir && !isTreeRoot && (
            <button
              type="button"
              onClick={() => void mutate("file")}
              title="New file"
            >
              <FilePlus2 size={13} />
            </button>
          )}
          {node.isDir && !isTreeRoot && (
            <button
              type="button"
              onClick={() => void mutate("folder")}
              title="New folder"
            >
              <FolderPlus size={13} />
            </button>
          )}
          {!protectedWorkspaceRoot && (
            <button
              type="button"
              onClick={() => void mutate("rename")}
              title="Rename"
            >
              <Pencil size={13} />
            </button>
          )}
          {!protectedWorkspaceRoot && (
            <button
              type="button"
              onClick={() => void mutate("delete")}
              title="Delete"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>
      {node.isDir && isOpen && (node.children ?? []).map((child) => (
        <TreeRow
          key={child.path}
          node={child}
          depth={depth + 1}
          expanded={expanded}
          onToggle={onToggle}
          onOpen={onOpen}
          onCreateFile={onCreateFile}
          onMutated={onMutated}
          onContextMenu={onContextMenu}
          onDragExternal={onDragExternal}
          onDropExternal={onDropExternal}
          externalSelection={externalSelection}
          workspaceSelection={workspaceSelection}
          selectedDirectory={selectedDirectory}
          selectedPath={selectedPath}
          onFileClick={onFileClick}
          onPointerDragStart={onPointerDragStart}
          shouldSuppressClick={shouldSuppressClick}
          externalDropTarget={externalDropTarget}
          isTreeRoot={false}
          scope={scope}
          decorations={decorations}
        />
      ))}
    </>
  );
}

export function FileTree({
  directoryBase,
  workspacePath,
  secretFolder,
  onOntology,
  activeFile,
  externalFocusPath,
  onOpenFile,
  onOpenFileInNewWidget,
  onOpenHistory,
  onExternalDirectoryChange,
  onDirectoryBaseUnavailable,
  onCollapse,
}: {
  directoryBase: string;
  workspacePath: string;
  secretFolder: string;
  onOntology?: (path: string, action: OntologyAction) => void;
  activeFile: FileRef | null;
  externalFocusPath: string;
  onOpenFile: (file: FileRef, created?: boolean) => void;
  onOpenFileInNewWidget: (file: FileRef) => void;
  onOpenHistory: (file: FileRef) => void;
  onExternalDirectoryChange: (
    directoryBase: string,
    focusPath: string,
  ) => Promise<void>;
  onDirectoryBaseUnavailable: () => void;
  onCollapse: () => void;
}) {
  const { t: tr } = useI18n();
  const [nodes, setNodes] = useState<FileTreeNode[]>([]);
  const [workspaceNodes, setWorkspaceNodes] = useState<FileTreeNode[]>([]);
  const [decorations, setDecorations] = useState<
    Map<string, FileTreeDecoration>
  >(new Map());
  const [decorationVersion, setDecorationVersion] = useState(0);
  const [, setFileActionVersion] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(() =>
    new Set(["files:."])
  );
  const [query, setQuery] = useState("");
  const [createFileDialog, setCreateFileDialog] = useState<
    {
      scope: TreeMode;
      directory: string;
      name: string;
      extension: string;
      customExtension: string;
    } | null
  >(null);
  const [contentResults, setContentResults] = useState<FileSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [externalSelection, setExternalSelection] = useState<Set<string>>(
    new Set(),
  );
  const [lastSelectedExternal, setLastSelectedExternal] = useState("");
  const [workspaceSelection, setWorkspaceSelection] = useState<Set<string>>(new Set());
  const [lastSelectedWorkspace, setLastSelectedWorkspace] = useState("");
  const [selectedDirectory, setSelectedDirectory] = useState<FileRef | null>(null);
  const [trashBusy, setTrashBusy] = useState(false);
  const [moveTarget, setMoveTarget] = useState<{ node: FileTreeNode; file: FileRef } | null>(null);
  const [draggedExternal, setDraggedExternal] = useState<
    Array<{ node: FileTreeNode; file: FileRef }>
  >([]);
  const [externalDropTarget, setExternalDropTarget] = useState<string | null>(
    null,
  );
  const draggedExternalRef = useRef<
    Array<{ node: FileTreeNode; file: FileRef }>
  >([]);
  const [draggedWorkspace, setDraggedWorkspace] = useState<
    { node: FileTreeNode; file: FileRef } | null
  >(null);
  const draggedWorkspaceRef = useRef<
    { node: FileTreeNode; file: FileRef } | null
  >(null);
  const pointerDragRef = useRef<
    {
      node: FileTreeNode;
      file: FileRef;
      pointerId: number;
      startX: number;
      startY: number;
      active: boolean;
    } | null
  >(null);
  const treeScrollRef = useRef<HTMLDivElement>(null);
  const dragGhostRef = useRef<HTMLDivElement>(null);
  const autoScrollBoundsRef = useRef<AutoScrollBounds | null>(null);
  const autoScrollRef = useRef<
    {
      pointer: { x: number; y: number };
      delta: number;
      frame: number;
      restingSince: number;
    } | null
  >(null);
  const suppressExternalClickUntilRef = useRef(0);
  const suppressNextRefreshRef = useRef(false);
  const [contextMenu, setContextMenu] = useState<
    { node: FileTreeNode; file: FileRef; x: number; y: number } | null
  >(null);
  const [selectedWorkspacePath, setSelectedWorkspacePath] = useState<
    string | null
  >(null);
  const [encryptedModalFile, setEncryptedModalFile] = useState<FileRef | null>(
    null,
  );
  const [trashDialog, setTrashDialog] = useState<TrashEntry[] | null>(null);
  const [workspaceMove, setWorkspaceMove] = useState<
    {
      items: Array<{ path: string; name: string; isDir: boolean }>;
      destination: string;
      leaveLink: boolean;
      source: "files" | "local";
      busy: boolean;
      error: string;
    } | null
  >(null);

  // A slower read started before another write must not replace the newer tree.
  const reloadVersion = useRef(0);
  const reload = useCallback(async () => {
    const version = ++reloadVersion.current;
    setLoading(true);
    try {
      if (directoryBase) {
        try {
          await setDirectoryBase(directoryBase);
          const files = await listFileTree();
          if (version !== reloadVersion.current) return;
          setNodes(files);
        } catch {
          if (version !== reloadVersion.current) return;
          setNodes([]);
          onDirectoryBaseUnavailable();
        }
      } else setNodes([]);
      const workspace = await listWorkspaceTree().catch(() => []);
      if (version === reloadVersion.current) setWorkspaceNodes(workspace);
    } finally {
      if (version === reloadVersion.current) setLoading(false);
    }
  }, [directoryBase, onDirectoryBaseUnavailable, workspacePath]);

  useEffect(() => {
    void reload();
    return () => { reloadVersion.current++; };
  }, [reload]);
  useEffect(() => {
    const refresh = () => setDecorationVersion((value) => value + 1);
    window.addEventListener("llm-hub:file-tree-decorations-changed", refresh);
    return () =>
      window.removeEventListener(
        "llm-hub:file-tree-decorations-changed",
        refresh,
      );
  }, []);
  useEffect(() => {
    const refresh = () => setFileActionVersion((value) => value + 1);
    window.addEventListener("llm-hub:plugin-file-actions-changed", refresh);
    return () =>
      window.removeEventListener(
        "llm-hub:plugin-file-actions-changed",
        refresh,
      );
  }, []);
  useEffect(() => {
    let cancelled = false;
    const targets = [
      ...treeDecorationTargets(workspaceNodes, "workspace"),
      ...treeDecorationTargets(nodes, "files"),
    ];
    void Promise.all(targets.map(async (target) => ({
      target,
      decoration: await fileTreeDecorationFor(target),
    }))).then((results) => {
      if (cancelled) return;
      const next = new Map<string, FileTreeDecoration>();
      for (const { target, decoration } of results) {
        if (decoration) {
          next.set(decorationKey(target.scope, target.path), decoration);
        }
      }
      setDecorations(next);
    });
    return () => {
      cancelled = true;
    };
  }, [decorationVersion, nodes, workspaceNodes]);
  useEffect(() => {
    const dispose = onWailsFileDrop((x, y, paths) => {
      if (!paths.length) return;
      const target = document.elementFromPoint(x, y)?.closest<HTMLElement>(
        "[data-workspace-drop]",
      );
      const destination = target?.dataset.workspaceDrop || "";
      void (async () => {
        const items: Array<{ path: string; name: string; isDir: boolean }> = [];
        for (const path of paths) {
          try {
            const info = await inspectLocalPath(path);
            if (info) {
              items.push({
                path: info.path,
                name: info.name,
                isDir: info.isDirectory,
              });
            }
          } catch { /* Invalid dropped paths are ignored. */ }
        }
        if (!items.length) return;
        setWorkspaceMove({
          items,
          destination,
          leaveLink: false,
          source: "local",
          busy: false,
          error: "",
        });
      })();
    });
    return () => dispose?.();
  }, []);
  useEffect(() => {
    setExternalSelection(new Set());
    setWorkspaceSelection(new Set());
    setSelectedDirectory(null);
    setSelectedWorkspacePath(null);
    setMoveTarget(null);
  }, [directoryBase, workspacePath]);
  useEffect(() => {
    const listener = (event: Event) => {
      const written = (event as CustomEvent<{ writtenPaths?: string[] }>).detail?.writtenPaths;
      if (written?.length) {
        const folders = newWorkspaceFolders(workspaceNodes, written);
        if (folders.length) setExpanded(current => new Set([...current, ...folders]));
      }
      if (suppressNextRefreshRef.current) {
        suppressNextRefreshRef.current = false;
        return;
      }
      void reload();
    };
    window.addEventListener("llm-hub:file-tree-refresh", listener);
    return () =>
      window.removeEventListener("llm-hub:file-tree-refresh", listener);
  }, [reload, workspaceNodes]);

  useEffect(() => {
    const normalized = query.trim();
    if (!normalized || !workspacePath) {
      setContentResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchWorkspaceFiles(normalized, 30).then(setContentResults).catch(
        () => setContentResults([]),
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [workspacePath, query]);

  const filtered = useMemo(() => visibleTree(workspaceNodes, query), [
    workspaceNodes,
    query,
  ]);
  const externalFiltered = useMemo(() => visibleTree(nodes, query), [
    nodes,
    query,
  ]);
  const focusedExternal = useMemo(
    () =>
      focusedExternalTree(externalFiltered, directoryBase, externalFocusPath),
    [directoryBase, externalFiltered, externalFocusPath],
  );
  const externalFocusActive = focusedExternal !== externalFiltered;
  const visibleExternalFilePaths = useMemo(
    () => treeFilePaths(focusedExternal, expanded),
    [expanded, focusedExternal],
  );
  const visibleWorkspaceFilePaths = useMemo(
    () => treeFilePaths(filtered, expanded, "workspace"), [filtered, expanded],
  );
  const selectedFiles = [
    ...Array.from(workspaceSelection).filter((path) => findTreeNode(workspaceNodes, path)?.isDir === false).map((path) => fileRef("workspace", path)),
    ...Array.from(externalSelection).filter((path) => findTreeNode(nodes, path)?.isDir === false).map((path) => fileRef("files", path)),
  ];
  const menuTrashTargets = contextMenu
    ? treeTrashTargets(contextMenu.file, contextMenu.node.isDir, selectedFiles)
    : [];
  const canMoveOrTrash = contextMenu && contextMenu.file.path !== "." &&
    !(contextMenu.file.scope === "workspace" && !contextMenu.node.path.includes("/") &&
      isProtectedWorkspaceRoot(contextMenu.node, 0));
  const visibleContentResults = contentResults;
  const rootName = directoryBase.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ||
    directoryBase;
  const showExternal = !!directoryBase && !!workspacePath &&
    !isSameOrNestedPath(directoryBase, workspacePath) &&
    !isSameOrNestedPath(workspacePath, directoryBase);
  const pluginContextActions = contextMenu &&
      (contextMenu.file.scope === "workspace" ||
        contextMenu.file.scope === "files")
    ? fileTreeContextMenuItemsFor({
      scope: contextMenu.file.scope,
      path: contextMenu.file.path,
      name: contextMenu.node.name,
      isDirectory: contextMenu.node.isDir,
    })
    : [];

  const beginExternalMove = (node: FileTreeNode, file: FileRef | null) => {
    if (!file) {
      draggedExternalRef.current = [];
      setDraggedExternal([]);
      setExternalDropTarget(null);
      return;
    }
    let items: Array<{ node: FileTreeNode; file: FileRef }>;
    if (!node.isDir && externalSelection.has(file.path)) {
      items = Array.from(externalSelection).map((selectedPath) => {
        const name = selectedPath.split("/").pop() || selectedPath;
        return {
          node: { name, path: selectedPath, isDir: false, size: 0, modTime: 0 },
          file: fileRef("files", selectedPath),
        };
      });
    } else items = [{ node, file }];
    draggedExternalRef.current = items;
    setDraggedExternal(items);
  };
  const requestExternalDrop = (destination: string, fallbackPayload = "") => {
    let items = draggedExternalRef.current;
    if (!items.length && fallbackPayload) {
      try {
        const parsed = JSON.parse(fallbackPayload) as {
          file?: FileRef;
          name?: string;
          isDir?: boolean;
        };
        if (parsed.file && parsed.name) {
          items = [{
            file: parsed.file,
            node: {
              path: parsed.file.path,
              name: parsed.name,
              isDir: parsed.isDir === true,
              size: 0,
              modTime: 0,
            },
          }];
        }
      } catch { /* Ignore invalid native drag payloads. */ }
    }
    if (!items.length) return;
    setWorkspaceMove({
      items: items.map(({ node, file }) => ({
        path: fileRefBackendPath(fileRef(
          "files",
          absoluteFilesPath(directoryBase, file.path),
        )),
        name: node.name,
        isDir: node.isDir,
      })),
      destination,
      leaveLink: false,
      source: "files",
      busy: false,
      error: "",
    });
    draggedExternalRef.current = [];
    setDraggedExternal([]);
    setExternalDropTarget(null);
  };
  const beginWorkspaceMove = (node: FileTreeNode, file: FileRef) => {
    const item = { node, file };
    draggedWorkspaceRef.current = item;
    setDraggedWorkspace(item);
  };
  const clearWorkspaceMove = () => {
    draggedWorkspaceRef.current = null;
    setDraggedWorkspace(null);
    setExternalDropTarget(null);
  };
  const moveTreeItem = async (
    node: FileTreeNode,
    source: FileRef,
    destination: string,
  ) => {
    const scope = source.scope as TreeMode;
    const issue = treeMoveIssue(
      scope === "workspace" ? workspaceNodes : nodes,
      source.path,
      destination,
    );
    if (issue) throw new Error(tr(`files.moveIssue.${issue}`));
    const target = workspaceMoveTarget(source.path, destination);
    await renameWithWikiLinks(source, fileRef(scope, target), tr("wiki.skipped"), tr("wiki.busy"));
    try {
      await relocateWorkspaceMemos([
        {
          sourcePaths:
            scope === "workspace"
              ? [source.path, fileRefBackendPath(source)]
              : [
                  source.path,
                  fileRefBackendPath(source),
                  absoluteFilesPath(directoryBase, source.path),
                ],
          destinationPath:
            scope === "workspace"
              ? target
              : absoluteFilesPath(directoryBase, target),
          isDirectory: node.isDir,
        },
      ]);
    } catch (memoError) {
      alert(
        tr("files.memoMoveFailed").replace(
          "{error}",
          memoError instanceof Error ? memoError.message : String(memoError),
        ),
      );
    }
    const remap = (path: string) =>
      path === source.path || (node.isDir && path.startsWith(`${source.path}/`))
        ? `${target}${path.slice(source.path.length)}`
        : path;
    const setSelection =
      scope === "workspace" ? setWorkspaceSelection : setExternalSelection;
    setSelection((current) => new Set(Array.from(current, remap)));
    if (scope === "workspace")
      setSelectedWorkspacePath((current) => (current ? remap(current) : current));
    setSelectedDirectory((current) =>
      current?.scope === scope ? fileRef(scope, remap(current.path)) : current,
    );
    setExpanded((current) => {
      const next = new Set(current);
      const parts = destination.split("/").filter((part) => part && part !== ".");
      for (let index = 0; index < parts.length; index++)
        next.add(`${scope}:${parts.slice(0, index + 1).join("/")}`);
      return next;
    });
    await reload();
    if (
      !node.isDir &&
      (scope === "workspace" ? workspaceSelection : externalSelection).has(
        source.path,
      )
    )
      onOpenFile(fileRef(scope, target));
    window.dispatchEvent(new Event("llm-hub:file-tree-refresh"));
  };
  const requestWorkspaceDrop = async (destination: string) => {
    const dragged = draggedWorkspaceRef.current;
    clearWorkspaceMove();
    if (
      !dragged ||
      !canMoveWorkspacePath(dragged.file.path, dragged.node.isDir, destination)
    )
      return;
    try {
      await moveTreeItem(dragged.node, dragged.file, destination);
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
      await reload();
    }
  };
  useEffect(() => {
    const dragOver = (event: DragEvent) => {
      if (!draggedExternalRef.current.length) return;
      const target = event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-workspace-drop]")
        : null;
      if (!target) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    };
    const dragEnter = (event: DragEvent) => {
      if (!draggedExternalRef.current.length) return;
      const target = event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-workspace-drop]")
        : null;
      if (target) {
        setExternalDropTarget(target.dataset.workspaceDrop || "");
      } else setExternalDropTarget(null);
    };
    const drop = (event: DragEvent) => {
      if (!draggedExternalRef.current.length) return;
      const target = event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-workspace-drop]")
        : null;
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      requestExternalDrop(
        target.dataset.workspaceDrop || "",
        event.dataTransfer?.getData("application/x-gemihub-tree-item") || "",
      );
    };
    document.addEventListener("dragover", dragOver, true);
    document.addEventListener("dragenter", dragEnter, true);
    document.addEventListener("drop", drop, true);
    return () => {
      document.removeEventListener("dragover", dragOver, true);
      document.removeEventListener("dragenter", dragEnter, true);
      document.removeEventListener("drop", drop, true);
    };
  });
  const selectTreeFile = (
    node: FileTreeNode,
    file: FileRef,
    event: MouseEvent,
  ) => {
    const path = file.path;
    const workspace = file.scope === "workspace";
    const setSelection = workspace ? setWorkspaceSelection : setExternalSelection;
    const setLastSelected = workspace
      ? setLastSelectedWorkspace
      : setLastSelectedExternal;
    const lastSelected = workspace ? lastSelectedWorkspace : lastSelectedExternal;
    const visiblePaths = workspace
      ? visibleWorkspaceFilePaths
      : visibleExternalFilePaths;
    setSelectedDirectory(null);
    setSelectedWorkspacePath(null);
    (workspace ? setExternalSelection : setWorkspaceSelection)(new Set());
    if (event.ctrlKey || event.metaKey) {
      setSelection((current) => {
        const next = new Set(current);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
      setLastSelected(path);
      return;
    }
    if (event.shiftKey && lastSelected) {
      const start = visiblePaths.indexOf(lastSelected);
      const end = visiblePaths.indexOf(path);
      if (start >= 0 && end >= 0) {
        setSelection(
          new Set(
            visiblePaths.slice(Math.min(start, end), Math.max(start, end) + 1),
          ),
        );
        return;
      }
    }
    setSelection(new Set([path]));
    setLastSelected(path);
    openTreeFile(file);
  };
  const toggleDirectory = (scope: TreeMode, path: string) => {
    setSelectedDirectory(fileRef(scope, path));
    setWorkspaceSelection(new Set());
    setExternalSelection(new Set());
    setSelectedWorkspacePath(null);
    setExpanded((current) => {
      const next = new Set(current);
      const key = `${scope}:${path}`;
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const startPointerDrag = (
    node: FileTreeNode,
    file: FileRef,
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0 || !event.isPrimary) return;
    pointerDragRef.current = {
      node,
      file,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    };
  };
  const updateDropTarget = (pointerX: number, pointerY: number) => {
    const target = document.elementFromPoint(pointerX, pointerY)
      ?.closest<HTMLElement>("[data-workspace-drop]");
    const destination = target?.dataset.workspaceDrop ?? "";
    const workspaceDrag = draggedWorkspaceRef.current;
    setExternalDropTarget(
      target &&
        (!workspaceDrag ||
          canMoveWorkspacePath(
            workspaceDrag.file.path,
            workspaceDrag.node.isDir,
            destination,
          ))
        ? destination
        : null,
    );
  };
  const stopAutoScroll = () => {
    const state = autoScrollRef.current;
    autoScrollRef.current = null;
    if (state) cancelAnimationFrame(state.frame);
  };
  const endAutoScroll = () => {
    stopAutoScroll();
    autoScrollBoundsRef.current = null;
  };
  // Only runs while the drag rests against an edge, so an ordinary drag across
  // the tree costs nothing: no animation frame, and one layout read per drag.
  const trackAutoScroll = (pointerX: number, pointerY: number) => {
    const container = treeScrollRef.current;
    if (!container) return;
    const bounds = autoScrollBoundsRef.current ??
      (autoScrollBoundsRef.current = container.getBoundingClientRect());
    const delta = treeAutoScrollDelta(bounds, pointerX, pointerY);
    if (!delta) {
      stopAutoScroll();
      return;
    }
    const running = autoScrollRef.current;
    if (running) {
      running.pointer = { x: pointerX, y: pointerY };
      running.delta = delta;
      return;
    }
    const state = {
      pointer: { x: pointerX, y: pointerY },
      delta,
      frame: 0,
      restingSince: performance.now(),
    };
    autoScrollRef.current = state;
    const step = () => {
      if (autoScrollRef.current !== state) return;
      state.frame = requestAnimationFrame(step);
      if (performance.now() - state.restingSince < AUTO_SCROLL_DELAY_MS) return;
      const element = treeScrollRef.current;
      if (!element) return;
      const before = element.scrollTop;
      element.scrollTop = before + state.delta;
      // The pointer has not moved, so the row under it only changes when the
      // list actually scrolled.
      if (element.scrollTop !== before) {
        updateDropTarget(state.pointer.x, state.pointer.y);
      }
    };
    state.frame = requestAnimationFrame(step);
  };
  useEffect(() => endAutoScroll, []);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const drag = pointerDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (
        !drag.active &&
        Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >=
          6
      ) {
        drag.active = true;
        suppressExternalClickUntilRef.current = Date.now() + 300;
        if (drag.file.scope === "workspace") {
          beginWorkspaceMove(drag.node, drag.file);
        } else beginExternalMove(drag.node, drag.file);
      }
      if (!drag.active) return;
      event.preventDefault();
      updateDropTarget(event.clientX, event.clientY);
      trackAutoScroll(event.clientX, event.clientY);
      // Moved on the node itself: a state update per pointermove would re-render
      // the whole tree while dragging.
      const ghost = dragGhostRef.current;
      if (ghost) {
        ghost.style.transform =
          `translate(${event.clientX + 14}px, ${event.clientY + 12}px)`;
        ghost.style.opacity = "1";
      }
    };
    const finish = (event: PointerEvent) => {
      const drag = pointerDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      pointerDragRef.current = null;
      endAutoScroll();
      if (!drag.active) return;
      suppressExternalClickUntilRef.current = Date.now() + 300;
      const underPointer = document.elementFromPoint(event.clientX, event.clientY);
      const target = underPointer?.closest<HTMLElement>("[data-workspace-drop]");
      if (!target) {
        const editor = underPointer?.closest<HTMLTextAreaElement>("textarea[data-wiki-scope]");
        if (event.type === "pointerup" && editor?.dataset.wikiScope === drag.file.scope && !drag.node.isDir) {
          const workspace = drag.file.scope === "workspace";
          const selected = workspace ? workspaceSelection : externalSelection;
          const paths = selected.has(drag.file.path) ? [...selected] : [drag.file.path];
          const text = wikiEmbeds(wikiFiles(workspace ? workspaceNodes : nodes), paths);
          if (text) editor.dispatchEvent(new CustomEvent("kiokuflow:wiki-drop", { detail: text }));
        }
        draggedExternalRef.current = [];
        setDraggedExternal([]);
        setExternalDropTarget(null);
        clearWorkspaceMove();
        return;
      }
      const destination = target.dataset.workspaceDrop || "";
      if (drag.file.scope === "workspace") {
        void requestWorkspaceDrop(destination);
      } else requestExternalDrop(destination);
    };
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", finish, true);
    document.addEventListener("pointercancel", finish, true);
    return () => {
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", finish, true);
      document.removeEventListener("pointercancel", finish, true);
    };
  });

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("blur", close);
    };
  }, [contextMenu]);

  const openTreeFile = (file: FileRef) => {
    setSelectedDirectory(null);
    setSelectedWorkspacePath(file.scope === "workspace" ? file.path : null);
    setWorkspaceSelection(new Set(file.scope === "workspace" ? [file.path] : []));
    setExternalSelection(new Set(file.scope === "files" ? [file.path] : []));
    if (file.path.toLowerCase().endsWith(".encrypted")) {
      setEncryptedModalFile(file);
      return;
    }
    if (dashboardPluginWidgetForPath(file.path)) {
      onOpenFile(file);
      return;
    }
    void readFileRef(file).then((result) => {
      if (result && isEncryptedFile(result.content)) {
        setEncryptedModalFile(file);
      } else onOpenFile(file);
    }).catch(() => onOpenFile(file));
  };

  const encryptFromMenu = async () => {
    const selected = contextMenu;
    setContextMenu(null);
    if (!selected || selected.node.isDir) return;
    const password = prompt(tr("files.encryptPassword")) || "";
    if (!password) return;
    try {
      await encryptWorkspaceFile(selected.file, password);
      await reload();
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    }
  };
  const showHistory = () => {
    const selected = contextMenu;
    if (!selected) return;
    setContextMenu(null);
    onOpenHistory(selected.file);
  };
  const duplicateFromMenu = async () => {
    const selected = contextMenu;
    if (!selected) return;
    setContextMenu(null);
    await duplicateFileRef(selected.file);
    await reload();
  };
  const openContainingFolderFromMenu = async () => {
    const selected = contextMenu;
    if (!selected) return;
    setContextMenu(null);
    try {
      await openContainingFolderRef(selected.file);
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    }
  };
  const openInNewWidgetFromMenu = () => {
    const selected = contextMenu;
    setContextMenu(null);
    if (!selected || selected.node.isDir) return;
    onOpenFileInNewWidget(selected.file);
  };
  const showParentDirectoryFromMenu = async () => {
    const selected = contextMenu;
    setContextMenu(null);
    if (!selected || selected.file.scope !== "files") return;
    const absolute = absoluteFilesPath(directoryBase, selected.file.path);
    const parent = filesystemParentPath(absolute);
    if (!parent) return;
    const parentBase = filesystemParentPath(parent);
    try {
      await onExternalDirectoryChange(
        parentBase || parent,
        parentBase ? parent : "",
      );
      setExternalSelection(new Set());
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    }
  };
  const moveIntoWorkspaceFromMenu = () => {
    const selected = contextMenu;
    setContextMenu(null);
    if (!selected || selected.file.scope !== "files") return;
    setWorkspaceMove({
      items: [{
        path: selected.file.path,
        name: selected.node.name,
        isDir: selected.node.isDir,
      }],
      destination: "",
      leaveLink: false,
      source: "files",
      busy: false,
      error: "",
    });
  };
  const confirmWorkspaceMove = async () => {
    if (!workspaceMove || workspaceMove.busy) return;
    const names = workspaceMove.items.map((item) =>
      item.name.toLocaleLowerCase()
    );
    if (new Set(names).size !== names.length) {
      setWorkspaceMove({
        ...workspaceMove,
        error: tr("files.duplicateNames"),
      });
      return;
    }
    setWorkspaceMove({ ...workspaceMove, busy: true, error: "" });
    try {
      const memoMoves: MemoPathMove[] = [];
      for (const [index, item] of workspaceMove.items.entries()) {
        const move = workspaceMove.source === "local"
          ? moveLocalPathIntoWorkspace
          : movePathIntoWorkspace;
        let movedResult: Awaited<ReturnType<typeof move>> | null = null;
        try {
          movedResult = await move(
            item.path,
            workspaceMove.destination,
            item.name,
            workspaceMove.leaveLink && item.isDir,
          );
        } catch (moveError) {
          if (
            workspaceMove.source !== "files" ||
            !confirm(
              tr("files.moveFailedCopy")
                .replace("{name}", item.name)
                .replace(
                  "{error}",
                  moveError instanceof Error
                    ? moveError.message
                    : String(moveError),
                ),
            )
          ) throw moveError;
          await copyPathIntoWorkspace(
            item.path,
            workspaceMove.destination,
            item.name,
          );
        }
        if (movedResult) {
          const sourcePath = fileRefFromBackendPath(item.path).path;
          memoMoves.push({
            sourcePaths: Array.from(
              new Set([
                item.path,
                sourcePath,
                movedResult.originalPath,
                /^(?:[a-z]:[\\/]|\/|\\\\)/i.test(sourcePath)
                  ? sourcePath
                  : absoluteFilesPath(directoryBase, sourcePath),
              ]),
            ),
            destinationPath: movedResult.workspacePath,
            isDirectory: item.isDir,
          });
        }
        if (index % 10 === 9) {
          await new Promise((resolve) => window.setTimeout(resolve, 0));
        }
      }
      const moved = new Set(
        workspaceMove.source === "files"
          ? workspaceMove.items.map((item) =>
            fileRefFromBackendPath(item.path).path.replace(/^\.\//, "")
          )
          : [],
      );
      const withoutMoved = (items: FileTreeNode[]): FileTreeNode[] =>
        items
          .filter((item) => !moved.has(item.path))
          .map((item) =>
            item.children
              ? { ...item, children: withoutMoved(item.children) }
              : item
          );
      setNodes((current) => withoutMoved(current));
      setWorkspaceMove(null);
      setExternalSelection(new Set());
      const focusedExternalMoved = !!externalFocusPath &&
        relocatedMemoSource(externalFocusPath, memoMoves) !== null;
      try {
        await relocateWorkspaceMemos(memoMoves);
      } catch (memoError) {
        alert(
          tr("files.memoMoveFailed").replace(
            "{error}",
            memoError instanceof Error ? memoError.message : String(memoError),
          ),
        );
      }
      await reload();
      if (focusedExternalMoved) {
        await onExternalDirectoryChange("", "");
        suppressNextRefreshRef.current = true;
      }
      window.dispatchEvent(new Event("llm-hub:file-tree-refresh"));
    } catch (error) {
      setWorkspaceMove((current) =>
        current
          ? {
            ...current,
            busy: false,
            error: error instanceof Error ? error.message : String(error),
          }
          : null
      );
    }
  };

  const trashFiles = async (targets: FileRef[]) => {
    if (trashBusy || !targets.length) return;
    setContextMenu(null);
    const message = targets.length > 1
      ? tr("files.trashConfirm").replace("{count}", String(targets.length))
      : tr("files.trashSingleConfirm").replace("{path}", () => targets[0].path);
    if (!confirm(message)) return;
    setTrashBusy(true);
    const deleted = new Set<string>();
    try {
      for (const file of targets) {
        await trashFileRef(file);
        deleted.add(fileRefBackendPath(file));
      }
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    } finally {
      setWorkspaceSelection(
        (current) =>
          new Set(
            Array.from(current).filter(
              (path) =>
                !deleted.has(fileRefBackendPath(fileRef("workspace", path))),
            ),
          ),
      );
      setExternalSelection(
        (current) =>
          new Set(
            Array.from(current).filter(
              (path) => !deleted.has(fileRefBackendPath(fileRef("files", path))),
            ),
          ),
      );
      setSelectedWorkspacePath((current) =>
        current && deleted.has(fileRefBackendPath(fileRef("workspace", current)))
          ? null
          : current,
      );
      setTrashBusy(false);
      window.dispatchEvent(new Event("llm-hub:file-tree-refresh"));
    }
  };
  const createInSelectedDirectory = async (kind: "file" | "folder") => {
    const destination = defaultCreateDirectory(selectedDirectory, activeFile, workspacePath, directoryBase);
    if (kind === "file") {
      setCreateFileDialog({
        scope: destination.scope as TreeMode,
        directory: destination.path,
        name: "",
        extension: ".md",
        customExtension: "",
      });
      return;
    }
    const name = prompt(
      "New folder name",
      "folder",
    )?.trim();
    if (!name) return;
    try {
      await createDirectoryRef(fileRef(destination.scope, joinPath(destination.path, name)));
      await reload();
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    }
  };

  const submitCreateFile = async () => {
    if (!createFileDialog) return;
    const baseName = createFileDialog.name.trim();
    const extension =
      (createFileDialog.extension === "custom"
        ? createFileDialog.customExtension
        : createFileDialog.extension).trim();
    if (!baseName || !extension) return;
    const normalizedExtension = extension.startsWith(".")
      ? extension
      : `.${extension}`;
    const name =
      baseName.toLowerCase().endsWith(normalizedExtension.toLowerCase())
        ? baseName
        : `${baseName}${normalizedExtension}`;
    const file = fileRef(
      createFileDialog.scope,
      joinPath(createFileDialog.directory, name),
    );
    try {
      await writeFileRef(file, "");
      setCreateFileDialog(null);
      setSelectedDirectory(null);
      setSelectedWorkspacePath(file.scope === "workspace" ? file.path : null);
      setWorkspaceSelection(new Set(file.scope === "workspace" ? [file.path] : []));
      setExternalSelection(new Set(file.scope === "files" ? [file.path] : []));
      await reload();
      onOpenFile(file, true);
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <aside
      className={`file-tree-panel ${
        draggedExternal.length || draggedWorkspace ? "file-move-active" : ""
      } ${externalDropTarget !== null ? "file-move-can-drop" : ""}`}
    >
      <div className="file-tree-mode-bar">
        <button
          type="button"
          className="workspace-directory-open"
          title="Open Workspace in Explorer"
          aria-label="Open Workspace in Explorer"
          onClick={() =>
            void openContainingFolderRef(fileRef("workspace", ".")).catch((
              error,
            ) => alert(error instanceof Error ? error.message : String(error)))}
        >
          <FolderOpen size={16} />
        </button>
        {workspacePath && (
          <>
            <button
              type="button"
              onClick={() => void createInSelectedDirectory("file")}
              title="New file"
            >
              <FilePlus2 size={15} />
            </button>
            <button
              type="button"
              onClick={() => void createInSelectedDirectory("folder")}
              title="New folder"
            >
              <FolderPlus size={15} />
            </button>
            <button
              type="button"
              onClick={() => void trashFiles(selectedFiles)}
              title={tr("files.trashSelection")}
              aria-label={tr("files.trashSelection")}
              disabled={trashBusy || selectedFiles.length === 0}
            >
              <Trash2 size={15} />
            </button>
            <button
              type="button"
              onClick={() => void listTrash().then(setTrashDialog)}
              title="Trash"
            >
              <ArchiveRestore size={15} />
            </button>
          </>
        )}
        <button
          type="button"
          className="file-tree-refresh"
          onClick={() => void reload()}
          title="Refresh"
        >
          <RefreshCw size={15} className={loading ? "spin" : ""} />
        </button>
        <button
          type="button"
          className="file-tree-collapse"
          onClick={onCollapse}
          title="Collapse FileTree"
        >
          <ChevronsLeft size={16} />
        </button>
      </div>
      {workspacePath && (
        <>
          <label className="file-tree-search">
            <Search size={14} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search files"
            />
          </label>
          <div
            ref={treeScrollRef}
            onKeyDown={(event) => {
              if (contextMenu || !selectedFiles.length || event.repeat ||
                !(event.target as HTMLElement).closest(".file-tree-entry")) return;
              if (event.key === "Delete" || event.key === "Backspace") {
                event.preventDefault();
                void trashFiles(selectedFiles);
              }
            }}
            className={`file-tree-scroll ${
              draggedExternal.length || draggedWorkspace
                ? "accept-external-drop"
                : ""
            }`}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            }}
            onDrop={(event) => {
              event.preventDefault();
              const payload = event.dataTransfer.getData(
                "application/x-gemihub-tree-item",
              );
              if (draggedWorkspaceRef.current) {
                event.stopPropagation();
                void requestWorkspaceDrop("");
              } else if (draggedExternalRef.current.length || payload) {
                event.stopPropagation();
                requestExternalDrop(
                  "",
                  payload,
                );
              }
            }}
          >
            {/* Dropping anywhere in the workspace area that is not a folder
                means the Workspace root, so a file can leave its folder without
                scrolling to the drop zone at the end of the tree. */}
            <section
              className={`file-tree-block workspace-block ${
                (draggedWorkspace || draggedExternal.length) &&
                  externalDropTarget === ""
                  ? "root-drop-target"
                  : ""
              }`}
              data-workspace-drop=""
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDrop={(event) => {
                event.preventDefault();
                const payload = event.dataTransfer.getData(
                  "application/x-gemihub-tree-item",
                );
                if (draggedWorkspaceRef.current) {
                  event.stopPropagation();
                  void requestWorkspaceDrop("");
                } else if (draggedExternalRef.current.length || payload) {
                  event.stopPropagation();
                  requestExternalDrop(
                    "",
                    payload,
                  );
                }
              }}
            >
              {filtered.map((node) => (
                <TreeRow
                  key={node.path}
                  node={node}
                  depth={0}
                  expanded={expanded}
                  onToggle={(path) => toggleDirectory("workspace", path)}
                  onOpen={openTreeFile}
                  onCreateFile={(directory) =>
                    setCreateFileDialog({
                      scope: "workspace",
                      directory,
                      name: "",
                      extension: ".md",
                      customExtension: "",
                    })}
                  onMutated={() => void reload()}
                  onDropExternal={requestExternalDrop}
                  externalDropTarget={externalDropTarget}
                  selectedPath={selectedWorkspacePath}
                  workspaceSelection={workspaceSelection}
                  selectedDirectory={selectedDirectory}
                  onFileClick={selectTreeFile}
                  onPointerDragStart={startPointerDrag}
                  shouldSuppressClick={() =>
                    Date.now() < suppressExternalClickUntilRef.current}
                  onContextMenu={(node, file, event) => {
                    event.preventDefault();
                    setContextMenu({
                      node,
                      file,
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                  scope="workspace"
                  decorations={decorations}
                />
              ))}
              {filtered.length === 0 && (
                <div className="file-tree-workspace-empty">
                  Workspace is empty.
                </div>
              )}
              <div
                className={`workspace-tree-drop-zone ${
                  draggedExternal.length || draggedWorkspace ? "active" : ""
                } ${externalDropTarget === "" ? "external-drop-target" : ""}`}
                data-workspace-drop=""
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const payload = event.dataTransfer.getData(
                    "application/x-gemihub-tree-item",
                  );
                  if (draggedWorkspaceRef.current) {
                    event.stopPropagation();
                    void requestWorkspaceDrop("");
                  } else if (draggedExternalRef.current.length || payload) {
                    event.stopPropagation();
                    requestExternalDrop(
                      "",
                      payload,
                    );
                  }
                }}
              >
                {draggedExternal.length || draggedWorkspace
                  ? tr("files.moveToRoot")
                  : ""}
              </div>
            </section>
            {query.trim() && visibleContentResults.some((item) =>
              item.preview
            ) && (
              <section className="file-tree-content-results">
                <strong>Content</strong>
                {visibleContentResults.filter((item) => item.preview).map((
                  item,
                ) => (
                  <button
                    key={`${item.path}:${item.line}`}
                    type="button"
                    onClick={() =>
                      openTreeFile(fileRef("workspace", item.path))}
                  >
                    <span>{item.path}{item.line ? `:${item.line}` : ""}</span>
                    <small>{item.preview}</small>
                  </button>
                ))}
              </section>
            )}
            {showExternal && (
              <section className="file-tree-block external-block">
                <header>
                  <span>{tr("files.workspaceExternal")}</span>
                  <small>{tr("files.multiSelectHint")}</small>
                </header>
                {(externalFocusActive ? focusedExternal : [{
                  name: rootName,
                  path: ".",
                  isDir: true,
                  size: 0,
                  modTime: 0,
                  children: externalFiltered,
                }]).map((node) => (
                  <TreeRow
                    key={`${directoryBase}:${node.path}`}
                    node={node}
                    depth={0}
                    expanded={expanded}
                    onToggle={(path) => toggleDirectory("files", path)}
                    onOpen={openTreeFile}
                    onCreateFile={(directory) => setCreateFileDialog({ scope: "files", directory, name: "", extension: ".md", customExtension: "" })}
                    onMutated={() => void reload()}
                    onDragExternal={beginExternalMove}
                    externalSelection={externalSelection}
                    selectedDirectory={selectedDirectory}
                    onFileClick={selectTreeFile}
                    onPointerDragStart={startPointerDrag}
                    shouldSuppressClick={() =>
                      Date.now() < suppressExternalClickUntilRef.current}
                    onContextMenu={(item, file, event) => {
                      event.preventDefault();
                      setContextMenu({
                        node: item,
                        file,
                        x: event.clientX,
                        y: event.clientY,
                      });
                    }}
                    isTreeRoot={!externalFocusActive}
                    scope="files"
                    decorations={decorations}
                  />
                ))}
              </section>
            )}
          </div>
        </>
      )}
      {contextMenu && (
        <div
          className="file-tree-context-menu"
          style={{
            left: contextMenu.x,
            ...(contextMenu.y > window.innerHeight / 2
              ? { bottom: window.innerHeight - contextMenu.y, maxHeight: contextMenu.y - 8 }
              : { top: contextMenu.y, maxHeight: window.innerHeight - contextMenu.y - 8 }),
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {pluginContextActions.map((action) => (
            <button
              key={`${action.pluginId}:${action.id}`}
              type="button"
              onClick={() => {
                const target = {
                  scope: contextMenu.file.scope as "workspace" | "files",
                  path: contextMenu.file.path,
                  name: contextMenu.node.name,
                  isDirectory: contextMenu.node.isDir,
                };
                setContextMenu(null);
                void Promise.resolve(action.onClick(target)).catch((error) =>
                  alert(error instanceof Error ? error.message : String(error))
                );
              }}
            >
              <GitCompareArrows size={14} />{action.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void openContainingFolderFromMenu()}
          >
            <FolderSearch size={14} />Open in Explorer
          </button>
          {contextMenu.file.scope === "files" &&
            filesystemParentPath(
              absoluteFilesPath(directoryBase, contextMenu.file.path),
            ) && (
            <button
              type="button"
              onClick={() => void showParentDirectoryFromMenu()}
            >
              <FolderOpen size={14} />
              {tr("files.showParentDirectory")}
            </button>
          )}
          {contextMenu.file.scope === "files" &&
            contextMenu.file.path !== "." && (
            <button type="button" onClick={moveIntoWorkspaceFromMenu}>
              <FolderOpen size={14} />Move into Workspace…
            </button>
          )}
          {canMoveOrTrash && (
            <button type="button" onClick={() => { setMoveTarget({ node: contextMenu.node, file: contextMenu.file }); setContextMenu(null); }}>
              <FolderInput size={14} />{tr("files.moveToFolder")}
            </button>
          )}
          {!contextMenu.node.isDir && (
            <>
              <button type="button" onClick={openInNewWidgetFromMenu}>
                <FilePlus2 size={14} />
                {tr("wiki.openNewWidget")}
              </button>
              {onOntology && contextMenu.file.scope === "workspace" && isOntologyCandidate(contextMenu.file.path, secretFolder) && (
                <details>
                  <summary>{tr("ontology.files")}</summary>
                  {(["test", "use", "generate"] as const).map(action => (
                    <button key={action} type="button" onClick={() => {
                      setContextMenu(null);
                      onOntology(contextMenu.file.path, action);
                    }}>{tr(`ontology.${action}`)}</button>
                  ))}
                </details>
              )}
              {contextMenu.file.path.toLowerCase().endsWith(".encrypted")
                ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEncryptedModalFile(contextMenu.file);
                      setContextMenu(null);
                    }}
                  >
                    <LockKeyhole size={14} />
                    {tr("files.openEncrypted")}
                  </button>
                )
                : (
                  <button type="button" onClick={() => void encryptFromMenu()}>
                    <LockKeyhole size={14} />
                    {tr("files.encrypt")}
                  </button>
                )}
              <button type="button" onClick={() => void duplicateFromMenu()}>
                <Copy size={14} />Duplicate
              </button>
              <button type="button" onClick={showHistory}>
                <History size={14} />History
              </button>
            </>
          )}
          {canMoveOrTrash && (
            <button type="button" disabled={trashBusy} onClick={() => void trashFiles(menuTrashTargets)}>
              <Trash2 size={14} />
              {tr("files.trash")}{menuTrashTargets.length > 1 && ` (${menuTrashTargets.length})`}
            </button>
          )}
        </div>
      )}
      {moveTarget && (
        <MoveToFolderDialog
          key={`${moveTarget.file.scope}:${moveTarget.file.path}`}
          item={moveTarget.node}
          nodes={moveTarget.file.scope === "workspace" ? workspaceNodes : nodes}
          rootName={moveTarget.file.scope === "workspace" ? "Workspace" : rootName}
          onMove={(destination) => moveTreeItem(moveTarget.node, moveTarget.file, destination)}
          onClose={() => setMoveTarget(null)}
        />
      )}
      {createFileDialog && (
        <div
          className="encrypted-file-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCreateFileDialog(null);
          }}
        >
          <section className="workspace-move-dialog create-file-dialog">
            <header>
              <strong>New file</strong>
              <button type="button" onClick={() => setCreateFileDialog(null)}>
                <X size={15} />
              </button>
            </header>
            <div>
              <p className="create-file-directory">{createFileDialog.scope === "workspace" ? "Workspace" : rootName} / {createFileDialog.directory === "." ? "" : createFileDialog.directory}</p>
              <label>
                <span>File name</span>
                <input
                  autoFocus
                  value={createFileDialog.name}
                  onChange={(event) =>
                    setCreateFileDialog({
                      ...createFileDialog,
                      name: event.target.value,
                    })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void submitCreateFile();
                    if (event.key === "Escape") setCreateFileDialog(null);
                  }}
                />
              </label>
              <label>
                <span>Extension</span>
                <select
                  value={createFileDialog.extension}
                  onChange={(event) =>
                    setCreateFileDialog({
                      ...createFileDialog,
                      extension: event.target.value,
                    })}
                >
                  <option value=".md">.md</option>
                  <option value=".txt">.txt</option>
                  <option value=".yaml">.yaml</option>
                  <option value=".json">.json</option>
                  <option value=".html">.html</option>
                  <option value="custom">Custom</option>
                </select>
              </label>
              {createFileDialog.extension === "custom" && (
                <label>
                  <span>Custom extension</span>
                  <input
                    value={createFileDialog.customExtension}
                    placeholder=".csv"
                    onChange={(event) =>
                      setCreateFileDialog({
                        ...createFileDialog,
                        customExtension: event.target.value,
                      })}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void submitCreateFile();
                      if (event.key === "Escape") setCreateFileDialog(null);
                    }}
                  />
                </label>
              )}
            </div>
            <footer>
              <button type="button" onClick={() => setCreateFileDialog(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                disabled={!createFileDialog.name.trim() ||
                  !(createFileDialog.extension === "custom"
                    ? createFileDialog.customExtension.trim()
                    : createFileDialog.extension)}
                onClick={() => void submitCreateFile()}
              >
                Create
              </button>
            </footer>
          </section>
        </div>
      )}
      {encryptedModalFile && (
        <EncryptedFileModal
          file={encryptedModalFile}
          onClose={() => setEncryptedModalFile(null)}
          onChanged={() => void reload()}
        />
      )}
      {trashDialog && (
        <div className="encrypted-file-modal-backdrop">
          <section className="file-lifecycle-dialog">
            <header>
              <strong>Trash</strong>
              <button onClick={() => setTrashDialog(null)}>
                <X size={15} />
              </button>
            </header>
            <div>
              {trashDialog.length === 0
                ? <p>Trash is empty.</p>
                : trashDialog.map((entry) => (
                  <article key={entry.id}>
                    <span>
                      {entry.originalPath}
                      <small>
                        {new Date(entry.deletedAt).toLocaleString()}
                      </small>
                    </span>
                    <button
                      onClick={() =>
                        void restoreTrash(entry.id).then(async () => {
                          await reload();
                          setTrashDialog(await listTrash());
                        })}
                    >
                      <RotateCcw size={13} />Restore
                    </button>
                  </article>
                ))}
            </div>
          </section>
        </div>
      )}
      {workspaceMove && (
        <div className="encrypted-file-modal-backdrop">
          <section className="workspace-move-dialog">
            <header>
              <strong>{tr("files.moveTitle")}</strong>
              <button
                type="button"
                disabled={workspaceMove.busy}
                onClick={() => setWorkspaceMove(null)}
              >
                <X size={15} />
              </button>
            </header>
            <div>
              <div className="workspace-move-warning">
                {workspaceMove.items.length === 1
                  ? tr("files.moveConfirmOne").replace(
                    "{name}",
                    workspaceMove.items[0].name,
                  )
                  : tr("files.moveConfirmMany").replace(
                    "{count}",
                    String(workspaceMove.items.length),
                  )}
              </div>
              <label>
                <span>{tr("files.moveSource")}</span>
                <div className="workspace-move-sources">
                  {workspaceMove.items.map((item) => (
                    <small key={item.path}>
                      {fileRefFromBackendPath(item.path).path}
                    </small>
                  ))}
                </div>
              </label>
              <label>
                <span>{tr("files.moveDestination")}</span>
                <input
                  value={workspaceMove.destination
                    ? `Workspace/${workspaceMove.destination}`
                    : "Workspace/"}
                  disabled
                />
              </label>
              {workspaceMove.items.length === 1 &&
                workspaceMove.items[0].isDir && (
                <>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={workspaceMove.leaveLink}
                      disabled={workspaceMove.busy}
                      onChange={(event) =>
                        setWorkspaceMove({
                          ...workspaceMove,
                          leaveLink: event.target.checked,
                        })}
                    />
                    <span>{tr("files.leaveLink")}</span>
                  </label>
                  <small>
                    {navigator.platform.toLowerCase().includes("win")
                      ? tr("files.junctionHint")
                      : tr("files.symlinkHint")}
                  </small>
                </>
              )}
              {workspaceMove.error && (
                <div className="settings-status">{workspaceMove.error}</div>
              )}
            </div>
            <footer>
              <button
                type="button"
                disabled={workspaceMove.busy}
                onClick={() => setWorkspaceMove(null)}
              >
                {tr("common.cancel")}
              </button>
              <button
                type="button"
                className="primary"
                disabled={workspaceMove.busy}
                onClick={() => void confirmWorkspaceMove()}
              >
                {workspaceMove.busy
                  ? tr("files.moving")
                  : tr("files.moveAction")}
              </button>
            </footer>
          </section>
        </div>
      )}
      {(draggedWorkspace || draggedExternal.length > 0) && (
        <div className="file-tree-drag-ghost" ref={dragGhostRef}>
          {(draggedWorkspace ?? draggedExternal[0]).node.isDir
            ? <Folder size={12} />
            : <File size={12} />}
          <span>
            {draggedExternal.length > 1
              ? `${draggedExternal.length} files`
              : (draggedWorkspace ?? draggedExternal[0]).node.name}
          </span>
        </div>
      )}
    </aside>
  );
}
