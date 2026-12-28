import { afterEach, expect, test, vi } from "vitest";
import { applyFileActionAndRefresh } from "./fileTreeEvents";

afterEach(() => vi.unstubAllGlobals());

test("only completed Workspace writes request folder expansion, without sending contents", async () => {
  const events = new EventTarget();
  const refreshes: unknown[] = [];
  events.addEventListener("llm-hub:file-tree-refresh", event => refreshes.push((event as CustomEvent).detail));
  const apply = vi.fn().mockRejectedValueOnce(new Error("write failed")).mockResolvedValue(undefined);
  vi.stubGlobal("window", Object.assign(events, { go: { main: { App: { ApplyPendingFileAction: apply } } } }));
  const action = { kind: "write", path: "workspace://Notes/Chat/result.md", content: "private" } as const;
  await expect(applyFileActionAndRefresh(action)).rejects.toThrow("write failed");
  expect(refreshes).toEqual([]);
  await applyFileActionAndRefresh(action);
  await applyFileActionAndRefresh({ ...action, path: "files://Notes/Chat/result.md" });
  await applyFileActionAndRefresh({ kind: "rename", path: action.path, newPath: "workspace://notes.md" });
  expect(refreshes).toEqual([
    { writtenPaths: ["Notes/Chat/result.md"] },
    { writtenPaths: [] },
    { writtenPaths: [] },
  ]);
});
