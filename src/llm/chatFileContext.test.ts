import { test } from "vitest";
import { assertEquals } from "../testing/assert";
import { attachedActiveFile, chatMessageForRequest, cliPrintMessageForRequest, hasGoogleSearchHistory, limitReplayedAttachments } from "./chatFileContext.ts";
import { resolveSlashCommand } from "./slashCommands.ts";

const commands = [{
  id: "review",
  name: "review",
  description: "Review attached content",
  promptTemplate: "Review: {content}",
  enabledMcpServers: [],
}];

test("removing the active chip excludes its content from slash commands and workflows", () => {
  const context = attachedActiveFile("private.md", [
    { path: "other.md", content: "Other attachment" },
  ]);
  assertEquals(context, null);
  assertEquals(
    resolveSlashCommand("/review", commands, context?.content ?? ""),
    "Review: ",
  );
});

test("an attached active file provides the same snapshot to commands and workflows", () => {
  const file = { path: "note.md", content: "Attached version" };
  const context = attachedActiveFile("note.md", [file]);
  file.content = "Edited after sending";
  assertEquals(context, { path: "note.md", content: "Attached version" });
  assertEquals(
    resolveSlashCommand("/review", commands, context?.content ?? ""),
    "Review: Attached version",
  );
});

test("cleared attachments and unattached editor switches have no active context", () => {
  assertEquals(attachedActiveFile("note.md", []), null);
  assertEquals(attachedActiveFile("new.md", [
    { path: "note.md", content: "Earlier file" },
  ]), null);
  assertEquals(attachedActiveFile(undefined, [
    { path: "note.md", content: "Manual attachment" },
  ]), null);
});

test("model history replays snapshots without substituting files from the current Workspace", () => {
  const message = chatMessageForRequest({ role: "user", content: "Review", promptText: "Review chapter one", attachedFiles: [
    { path: "notes.md", type: "text", name: "notes.md", content: "Original text" },
    { path: "missing.md", type: "text", name: "missing.md" },
    { path: "book.pdf", type: "pdf", name: "book.pdf", content: "data:application/pdf;base64,cGRm" },
  ] });
  assertEquals(message.content.includes("Review chapter one"), true);
  assertEquals(message.content.includes("Original text"), true);
  assertEquals(message.content.includes("missing.md"), false);
  assertEquals(message.attachments, [{name: "book.pdf", mimeType: "application/pdf", data: "cGRm"}]);
});

test("Claude keeps text snapshots separate and reuses legacy attachments when a snapshot is missing", () => {
  const pdf = { name: "archive.pdf", mimeType: "application/pdf", data: "cGRm" };
  const message = cliPrintMessageForRequest({
    role: "user", content: "Review", promptText: "Review chapter one",
    attachedFiles: [
      { path: "docs/note.md", name: "note.md", type: "text", content: "日本語" },
      { path: "archive.pdf", name: "archive.pdf", type: "pdf" },
      { path: "missing.md", name: "missing.md", type: "text" },
      { path: "captured.png", name: "captured.png", type: "image", content: "data:image/png;base64,AA==" },
    ],
    attachments: [pdf],
  });
  assertEquals(message.content, "Review chapter one");
  assertEquals(message.attachments, [
    { name: "docs/note.md", mimeType: "text/plain", text: "日本語", data: "" }, pdf,
    { name: "missing.md", mimeType: "text", data: "" },
    { name: "captured.png", mimeType: "image/png", data: "AA==" },
  ]);
});

test("Antigravity recognizes Google-grounded history including saved source-only messages", () => {
  assertEquals(hasGoogleSearchHistory([{ role: "assistant", content: "reply", provider: "gemini", webSearchUsed: true, externalSearchProvider: "brave" }]), false);
  assertEquals(hasGoogleSearchHistory([{ role: "assistant", content: "reply", provider: "vertex", webSearchUsed: true }]), true);
  assertEquals(hasGoogleSearchHistory([{ role: "assistant", content: "reply", provider: "gemini", webSearchSources: [{title: "source", url: "url"}] }]), true);
  assertEquals(hasGoogleSearchHistory([{ role: "assistant", content: "reply", provider: "openai", webSearchUsed: true }]), false);
});

test("API replay keeps the latest turn whole and limits earlier attachments", () => {
  const file = (path: string, content: string, automatic = false) =>
    ({ path, name: path, type: "text" as const, content, automatic });
  const history = [
    { role: "user" as const, content: "one", attachedFiles: [file("big.md", "x".repeat(30)), file("note.md", "same", true)] },
    { role: "assistant" as const, content: "ok" },
    { role: "user" as const, content: "two", attachedFiles: [file("small.md", "y".repeat(10)), file("note.md", "same", true)] },
    { role: "user" as const, content: "now", attachedFiles: [file("note.md", "same", true), file("huge.md", "z".repeat(100))] },
  ];
  const limited = limitReplayedAttachments(history, 20);
  // The repeated note is sent once, with the latest turn; files past the budget become a notice.
  assertEquals(limited[3].attachedFiles?.map(item => item.content?.length), [4, 100]);
  assertEquals(limited[2].attachedFiles?.map(item => item.path), ["small.md"]);
  assertEquals(limited[0].attachedFiles?.map(item => [item.path, item.content]), [["big.md", undefined]]);
  const request = chatMessageForRequest(limited[0]);
  assertEquals(request.content, "one");
  assertEquals(history[0].attachedFiles[0].content.length, 30);
});

test("provider requests keep tool results attached to their original assistant turn", () => {
  const message = { role: "assistant" as const, content: "Done", toolHistory: "read_file (note.md): original text" };
  for (const serialize of [chatMessageForRequest, cliPrintMessageForRequest]) {
    assertEquals(JSON.parse(JSON.stringify(serialize(message))).toolHistory, message.toolHistory);
  }
});

test("open Workspace PDFs are referenced by path for page or section reads in API and CLI chat", () => {
  const ref = { name: "paper.pdf", path: "papers/paper.pdf", type: "pdf" as const, content: "", workspacePdfReference: true };
  for (const serialize of [chatMessageForRequest, cliPrintMessageForRequest]) {
    const message = serialize({ role: "user", content: "Introductionの節を翻訳して", attachedFiles: [ref] });
    assertEquals(message.content.includes('Referenced Workspace PDF: "papers/paper.pdf"'), true);
    assertEquals(message.content.includes("read_pdf_outline"), true);
    assertEquals(message.content.includes("--- BEGIN FILE:"), false);
    assertEquals(message.attachments?.length ?? 0, 0);
    const missing = serialize({ role: "user", content: "23ページを翻訳して", attachedFiles: [{ ...ref, content: undefined }] });
    assertEquals(missing.content, "23ページを翻訳して");
  }
});
