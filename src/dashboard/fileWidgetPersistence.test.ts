import { test } from "vitest";
import { assertEquals } from "../testing/assert";
import { applyFileWidgetEdit, fileWidgetWriteKey, persistedFileWidgetConfig, shouldPersistFileWidgetText } from "./fileWidgetPersistence.ts";
import { parseDashboard, serializeDashboard } from "./dashboardFile";
import { emptyDashboard } from "./types";

test("unbound drafts survive a dashboard save and reopen, including a cleared draft", () => {
  for (const type of ["file", "markdown"]) {
    for (const content of ["draft\n", ""]) {
      const config = { fileName: "Untitled.md", content, mode: "raw" };
      const dashboard = emptyDashboard();
      dashboard.widgets.push({
        id: "draft", title: "File", type, layout: { x: 0, y: 0, w: 4, h: 4 },
        config: persistedFileWidgetConfig({ ...config, path: "" }),
      });
      assertEquals(parseDashboard(serializeDashboard(dashboard))?.widgets[0].config, config);
    }
  }
});

test("dashboard saves omit cached text for referenced files, binary previews and decrypted files", () => {
  const file = { scope: "workspace", path: "Notes/a.md" };
  const cached = { fileName: "a.md", content: "cached text" };
  assertEquals(persistedFileWidgetConfig({ ...cached, file }), { file });
  assertEquals(persistedFileWidgetConfig({ ...cached, filePath: "workspace://Notes/a.md" }), { file });
  assertEquals(persistedFileWidgetConfig({ ...cached, encrypted: true }), { encrypted: true });
  assertEquals(persistedFileWidgetConfig({ fileName: "a.pdf", content: "preview" }), {});
});

test("file widgets never text-save binary previews", () => {
  const pdf = "data:application/pdf;base64,JVBERi0xLjQ=";
  assertEquals(shouldPersistFileWidgetText("document.pdf", "", pdf), false);
  assertEquals(
    shouldPersistFileWidgetText("book.epub", "", "<html>preview</html>"),
    false,
  );
  assertEquals(shouldPersistFileWidgetText("image.png", "", pdf), false);
});

test("file widgets save only changed text content", () => {
  assertEquals(shouldPersistFileWidgetText("note.md", "before", "after"), true);
  assertEquals(shouldPersistFileWidgetText("note.md", "same", "same"), false);
  assertEquals(shouldPersistFileWidgetText("note.txt", "before", "data: 123"), true);
  assertEquals(
    shouldPersistFileWidgetText("note.md", "before", undefined),
    false,
  );
});

test("widgets sharing a disk file share a write key across scopes and Windows path spellings", () => {
  const workspace = { scope: "workspace" as const, path: "Notes/B.txt" };
  const files = { scope: "files" as const, path: "./b.txt" };
  assertEquals(fileWidgetWriteKey(workspace, "C:/Workspace", ""), fileWidgetWriteKey(files, "", "c:/workspace/notes"));
  assertEquals(fileWidgetWriteKey(workspace, "/vault", "") === fileWidgetWriteKey(files, "", "/other"), false);
  assertEquals(fileWidgetWriteKey(workspace, "", "") === fileWidgetWriteKey({ ...workspace, scope: "files" }, "", ""), false);
});

test("a shared file edit updates each view's content while retaining its mode and file reference", () => {
  const file = { scope: "workspace" as const, path: "Notes/B.txt" };
  const source = { id: "one", type: "file", title: "File", layout: { x: 0, y: 0, w: 4, h: 4 },
    config: { file, content: "AB", mode: "raw" } };
  const peer = { ...source, id: "two", type: "markdown",
    config: { file: { scope: "files", path: "B.txt" }, content: "A", mode: "preview" } };
  const other = { ...source, id: "three", config: { file: { ...file, path: "C.txt" }, content: "A" } };
  const draft = { ...source, id: "four", config: { content: "independent" } };
  const root = "/vault";
  const files = "/vault/Notes";
  const result = applyFileWidgetEdit([source, peer, other, draft], source, fileWidgetWriteKey(file, root, files), root, files);
  assertEquals(result.map(widget => widget.config), [
    source.config, { ...peer.config, content: "AB", contentRevision: 1 }, other.config, draft.config,
  ]);
});
