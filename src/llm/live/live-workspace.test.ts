import { afterEach, expect, test, vi } from "vitest";
import { defaultChatSettings, defaultRAGSetting } from "../settings";
import { autoApproved, createLiveWorkspaceRunner } from "./live-workspace";
import { liveToolDefinitions } from "./live-tool-definitions";

afterEach(() => vi.unstubAllGlobals());

test("routes Live RAG to the selected Desktop index without opening any Workspace files", async () => {
  const SearchRAG = vi
    .fn()
    .mockResolvedValue([{ filePath: "indexed.md", text: "Indexed passage" }]);
  const ReadLiveWorkspaceTool = vi.fn();
  vi.stubGlobal("window", {
    go: {
      main: {
        App: {
          GetWorkspaceState: async () => ({
            activeWorkspaceId: "test",
            workspaces: [{ id: "test", path: "/test" }],
          }),
          SearchRAG,
          ReadLiveWorkspaceTool,
        },
      },
    },
  });
  const run = createLiveWorkspaceRunner({
    workspace: "/test",
    ragName: "Notes",
    settings: {
      ...defaultChatSettings,
      ragSettings: { Notes: defaultRAGSetting },
    },
    currentFile: () => null,
  });
  expect(
    liveToolDefinitions({
      fileAccess: false,
      discovery: false,
      ragEnabled: true,
    }).map(({ name }) => name),
  ).toEqual(["rag_search"]);
  await expect(
    run(
      { id: "rag-1", name: "rag_search", args: { query: "launch" } },
      new AbortController().signal,
    ),
  ).resolves.toMatchObject({
    results: [{ filePath: "indexed.md", text: "Indexed passage" }],
  });
  expect(SearchRAG).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Notes", query: "launch" }),
  );
  expect(ReadLiveWorkspaceTool).not.toHaveBeenCalled();
});

test("Live checks all open editors before calling the native append and releases them on failure", async () => {
  const events = new EventTarget();
  const WriteLiveNote = vi.fn().mockRejectedValue(new Error("disk changed"));
  const app = {
    GetWorkspaceState: async () => ({ activeWorkspaceId: "test", workspaces: [{ id: "test", path: "/test" }] }),
    ReadLiveWorkspaceTool: async () => ({ content: "other editor" }),
    WriteLiveNote,
  };
  vi.stubGlobal("window", Object.assign(events, { go: { main: { App: app } } }));
  const release = vi.fn();
  let dirty = true;
  events.addEventListener("llm-hub:check-live-note", event => {
    const { detail } = event as CustomEvent<import("./live-note-editors").LiveNoteEditorCheck>;
    expect(detail.path).toBe("other.md");
    detail.release.push(release);
    if (dirty) event.preventDefault();
    else detail.expected = "other editor";
  });
  const run = createLiveWorkspaceRunner({
    workspace: "/test", ragName: "", settings: { ...defaultChatSettings, fileToolMode: "all" },
    review: async () => true, currentFile: () => null,
  });
  const append = () => run({id: "call", name: "append_to_note", args: {path: "other.md", content:"extra"}}, new AbortController().signal);
  await expect(append()).rejects.toThrow(/save/i);
  expect(WriteLiveNote).not.toHaveBeenCalled();
  dirty = false;
  await expect(append()).rejects.toThrow("disk changed");
  expect(WriteLiveNote).toHaveBeenCalledWith("/test", "append_to_note", "other.md", "extra", "other editor");
  expect(release.mock.calls).toEqual([[undefined], [undefined]]);
  WriteLiveNote.mockResolvedValue("other.md");
  await expect(append()).resolves.toEqual({success: true, path: "other.md"});
  expect(release).toHaveBeenLastCalledWith("other editor\nextra");
});

test("Live edits require a unique match, review and an unchanged Workspace", async () => {
  const WriteLiveNote = vi.fn().mockResolvedValue("doc.md");
  let path = "/test";
  const app = {
    GetWorkspaceState: async () => ({ activeWorkspaceId: "test", workspaces: [{ id: "test", path }] }),
    ReadLiveWorkspaceTool: async () => ({ content: "one and one" }),
    WriteLiveNote,
  };
  vi.stubGlobal("window", Object.assign(new EventTarget(), {go:{main:{App:app}}}));
  const review = vi.fn<() => Promise<boolean | string>>().mockResolvedValueOnce(false).mockResolvedValueOnce("shorter").mockResolvedValueOnce(true)
    .mockImplementationOnce(async () => { path = "/changed"; return true; });
  const run = createLiveWorkspaceRunner({
    workspace: "/test", ragName: "", settings: {...defaultChatSettings, fileToolMode:"all"},
    currentFile: () => ({ path: "doc.md", content:"one and one" }), review,
  });
  const edit = (oldText: string, file = "doc.md") => run({id:"edit", name:"edit_note", args:{path:file, oldText, content:"$&"}}, new AbortController().signal);
  await expect(edit("one")).rejects.toThrow(/once/);
  await expect(edit("and", "notes/../doc.md")).rejects.toThrow(/relative/);
  expect(review).not.toHaveBeenCalled();
  await expect(edit("and")).resolves.toMatchObject({cancelled:true});
  await expect(edit("and")).resolves.toMatchObject({additionalRequest:"shorter"});
  expect(WriteLiveNote).not.toHaveBeenCalled();
  await expect(edit("and")).resolves.toMatchObject({success:true});
  expect(WriteLiveNote).toHaveBeenCalledWith("/test","edit_note","doc.md","one $& one","one and one");
  await expect(edit("and")).rejects.toThrow(/Workspace has changed/);
  expect(WriteLiveNote).toHaveBeenCalledTimes(1);
});

test("Live approvals respect exact note and folder boundaries", () => {
  const target = "notes/a.md";
  expect(autoApproved("review", target, target)).toBe(false);
  expect(autoApproved("file", target, target)).toBe(true);
  expect(autoApproved("file", target, "notes/b.md")).toBe(false);
  expect(autoApproved("folder", target, "notes/sub/b.md")).toBe(true);
  expect(autoApproved("folder", target, "notes2/b.md")).toBe(false);
  expect(autoApproved("folder", "root.md", "notes/b.md")).toBe(false);
  expect(autoApproved("all", "", "notes/b.md")).toBe(true);
});
