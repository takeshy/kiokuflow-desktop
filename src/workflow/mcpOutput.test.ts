import { expect, test, vi } from "vitest";
import { defaultChatSettings } from "../llm/settings";
import type { ChatRequest } from "../lib/wailsBackend";
import { executeWorkflow } from "./executor";
import { parseWorkflowFile } from "./parser";
import { workflowFiles, workflowSaveTargets } from "./fileOutput";
import { inlineMcpImages } from "../mcp/resultContent";

test.each(["exported", ""])("an HTTP MCP node passes images and saves linked files with caption %j", async (caption) => {
  const received: ChatRequest[] = [];
  const writes: Array<[string, string]> = [];
  const content = [
    { type: "text", text: caption },
    { type: "image", mimeType: "image/png", data: "cG5n" },
    { type: "image", mimeType: "image/jpeg", data: "anBn" },
    { type: "resource", resource: { uri: "export://job/schema.json", mimeType: "application/json", text: "{}" } },
    { type: "resource_link", name: "../private/report.pdf", uri: "export://job/42", mimeType: "application/pdf" },
  ];
  const calls: string[] = [];
  const write = async (path: string, data: string) => { writes.push([path, data]); };
  const refreshes: string[][] = [];
  const events = new EventTarget();
  events.addEventListener("llm-hub:file-tree-refresh", event => {
    refreshes.push((event as CustomEvent).detail.writtenPaths);
  });
  vi.stubGlobal("window", Object.assign(events, { go: { main: { App: {
    WorkflowHTTPRequest: async (req: { url: string; method: string; body?: string; headers: Record<string, string> }) => {
      expect(req.url).toBe("https://mcp.test");
      const rpc = req.body ? JSON.parse(req.body) : {};
      calls.push(rpc.method || req.method);
      if (rpc.method !== "initialize") expect(req.headers["Mcp-Session-Id"]).toBe("test-session");
      const result = rpc.method === "tools/call" ? { content }
        : rpc.method === "resources/read" ? { contents: [{ uri: rpc.params.uri, blob: "cGRm" }] } : {};
      return { status: 200, headers: { "Mcp-Session-Id": "test-session" }, body: JSON.stringify({ jsonrpc: "2.0", result }) };
    },
    ReadWorkspaceFile: async () => null, WriteWorkspaceFile: write, WriteWorkspaceBinaryFile: write,
    Chat: async (request: ChatRequest) => { received.push(request); return { content: "done" }; },
  } } } }));
  try {
    const path = "export.workflow.yaml";
    const run = await executeWorkflow(parseWorkflowFile(`name: export
nodes:
  - id: export
    type: mcp
    url: https://mcp.test
    tool: export
    confirm: false
    saveTo: caption
    saveImageTo: photos
    saveFileTo: files
    next: analyze
  - id: analyze
    type: command
    prompt: Describe
    attachments: photos
    next: save
  - id: save
    type: file-save
    source: files
    path: Exports/
    savePathTo: saved`, path), path, { interactionMode: "headless", chatSettings: defaultChatSettings });
    expect(run.status, JSON.stringify(run.logs)).toBe("completed");
    expect(run.variables.caption).toBe(caption);
    expect(received[0].messages.at(-1)?.attachments).toEqual([
      { name: "mcp-image-1.png", mimeType: "image/png", data: "cG5n" },
      { name: "mcp-image-2.jpg", mimeType: "image/jpeg", data: "anBn" },
    ]);
    expect(writes).toEqual([["Exports/mcp-file-1.png","cG5n"],["Exports/mcp-file-2.jpg","anBn"],["Exports/schema.json","{}"],["Exports/report.pdf","cGRm"]]);
    expect(refreshes).toEqual([writes.map(([path]) => path)]);
    expect(JSON.parse(String(run.variables.saved))).toEqual(writes.map(([path]) => path));
    expect(calls).toEqual(["initialize", "notifications/initialized", "tools/call", "resources/read", "DELETE"]);
    expect(inlineMcpImages({ content })).toEqual(content.slice(1,3).map(({mimeType,data})=>({mimeType,data})));
    expect(inlineMcpImages({ content, isError: true })).toEqual([]);
  } finally { vi.unstubAllGlobals(); }
});

test("file-save handles empty batches and rejects duplicate output paths before writing", () => {
  expect(workflowSaveTargets(workflowFiles("[]"), "Exports/")).toEqual([]);
  const files = [{ basename:"photo.png", data:"a" },{ basename:"Photo.png", data:"b" }];
  expect(() => workflowSaveTargets(files, "Exports/")).toThrow("Duplicate");
  expect(() => workflowSaveTargets(files, "out.png")).toThrow("directory");
});
