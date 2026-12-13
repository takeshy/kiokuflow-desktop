import { afterEach, expect, test, vi } from "vitest";
import { fileRef } from "./fileRef";
import { renameWithWikiLinks, wikiCandidates } from "./wikiTree";
import { transformWikiLinks } from "./wikiLinks";
import { extractMarkdownSubpath } from "./wikiSubpath";
import { wikiQuery } from "../components/useWikiInput";

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const notes = new Map([
    ["new/a.md", "![[old/image.png]]"],
    ["reference.md", "[[old/a#Heading|Text]]"],
    ["dirty.md", "[[old/a]]"],
    ["private.md", "---\nencrypted: true\n---\n[[old/a]]"],
    ["KiokuFlow/conflict-backups/backup.md", "[[old/a]]"],
  ]);
  const node = (path: string) => ({ path, name: path.split("/").pop(), isDir: false });
  const app = {
    ListWorkspaceTree: async () => [
      { isDir: true, path: "old", name: "old", children: [node("old/a.md"), node("old/image.png")] },
      node("a.md"), ...[...notes.keys()].slice(1).map(node),
    ],
    GetWorkspaceState: async () => ({ activeWorkspaceId: "w", workspaces: [{ id: "w", path: "/notes" }] }),
    RenameWorkspaceFile: vi.fn().mockResolvedValue(undefined),
    ReadWorkspaceFile: vi.fn(async (path: string) => ({ content: notes.get(path) })),
    ReplaceWikiNote: vi.fn(async (_scope, _base, path, before, after) => {
      expect(notes.get(path)).toBe(before);
      notes.set(path, after);
    }),
  };
  const events = new EventTarget();
  vi.stubGlobal("window", Object.assign(events, {go: {main: {App: app}}}));
  vi.stubGlobal("alert", vi.fn());
  const move = () => renameWithWikiLinks(fileRef("workspace", "old"), fileRef("workspace", "new"), "skipped", "busy");
  return { app, notes, events, move };
}

test("a folder move updates links in moved and stationary notes without touching drafts or backups", async () => {
  const { app, notes, events, move } = fixture();
  events.addEventListener("llm-hub:check-live-note", event => {
    if ((event as CustomEvent).detail.path === "dirty.md") event.preventDefault();
  });
  await move();
  expect(app.RenameWorkspaceFile).toHaveBeenCalledWith("old", "new");
  expect(notes.get("new/a.md")).toBe("![[new/image.png]]");
  expect(notes.get("reference.md")).toBe("[[new/a#Heading|Text]]");
  expect(notes.get("dirty.md")).toBe("[[old/a]]");
  expect(app.ReplaceWikiNote).toHaveBeenCalledTimes(2);
  expect(alert).toHaveBeenCalledWith("skipped\ndirty.md");
});

test("an open draft can veto a rename and failed moves never rewrite links", async () => {
  const { app, events, move } = fixture();
  events.addEventListener("kiokuflow:tree-rename", e => e.preventDefault(), { once: true });
  await expect(move()).rejects.toThrow("busy");
  expect(app.RenameWorkspaceFile).not.toHaveBeenCalled();
  app.RenameWorkspaceFile.mockRejectedValue(new Error("exists"));
  await expect(move()).rejects.toThrow("exists");
  expect(app.ReplaceWikiNote).not.toHaveBeenCalled();
});

test("embeds do not guess a namesake or change code examples", async () => {
  fixture();
  expect(await wikiCandidates("workspace", "old", "#wiki:a")).toEqual([]);
  expect(await wikiCandidates("workspace", "", "#wikiembed:old%2Fa%23Heading")).toEqual(["old/a.md"]);
  expect(transformWikiLinks("`![[a]]` [[a]][[b]]")).toBe("`![[a]]` [a](#wiki:a)[b](#wiki:b)");
  expect(extractMarkdownSubpath("# A\none\n## B\ntwo\n# End", "A")).toBe("# A\none\n## B\ntwo");
  expect(extractMarkdownSubpath("prev\n\nparagraph ^here\n\nnext", "^here")).toBe("paragraph");
  expect(wikiQuery("![[a", 4)).toBe("a");
  expect(wikiQuery("[[a]]", 5)).toBeUndefined();
});

test("Files renames only read and write the selected Files root", async () => {
  const app = {
    GetDirectoryBase: async () => "/files",
    ListFileTree: async () => ["plan.md", "index.md"].map(path => ({ path, name: path, isDir: false })),
    RenameFile: vi.fn().mockResolvedValue(undefined),
    ReadFile: vi.fn(async (path: string) => ({ content: path === "files://index.md" ? "[[plan]]" : "text" })),
    ReplaceWikiNote: vi.fn().mockResolvedValue(undefined),
  };
  vi.stubGlobal("window", Object.assign(new EventTarget(), { go: { main: { App: app } } }));
  await renameWithWikiLinks(fileRef("files", "plan.md"), fileRef("files", "memo.md"), "skipped", "busy");
  expect(app.RenameFile).toHaveBeenCalledWith("files://plan.md", "files://memo.md");
  expect(app.ReplaceWikiNote).toHaveBeenCalledWith("files", "/files", "index.md", "[[plan]]", "[[memo]]");
});
