import { test } from "vitest";
import { assertEquals, assertStringIncludes } from "../testing/assert";
import { mcpAppInfoFromResult } from "./appInfo.ts";
import type { MCPServerConfig } from "../llm/settings.ts";

const server: MCPServerConfig = { id: "one", name: "Apps", transport: "http", url: "https://example.com/mcp", headers: { Authorization: "Bearer test" }, command: "", args: [], env: {}, framing: "content-length", enabled: true, toolHints: [], verified: true, oauth: false };

test("MCP Apps metadata loads ui resources and remains reopenable", async () => {
  const app = await mcpAppInfoFromResult({ readResource: (uri) => Promise.resolve({ uri, mimeType: "text/html", text: "<main>App</main>", _meta: { ui: { csp: { resourceDomains: ["https://unpkg.com"] } } } }) }, { content: [{ type: "text", text: "done" }], _meta: { ui: { resourceUri: "ui://result/app.html" } } }, "render", server);
  assertStringIncludes(app?.html ?? "", "Content-Security-Policy");
  assertStringIncludes(app?.html ?? "", "https://unpkg.com");
  assertStringIncludes(app?.html ?? "", "<main>App</main>");
  assertEquals(app?.serverUrl, server.url);
  assertEquals(app?.serverConfig?.transport, "http");
  assertEquals((app?.toolResult.content as Array<{ text?: string }>)[0].text, "done");
});

test("MCP Apps metadata accepts the flat ui/resourceUri key", async () => {
  const app = await mcpAppInfoFromResult({ readResource: (uri) => Promise.resolve({ uri, mimeType: "text/html", text: "<main>Flat</main>" }) }, { content: [{ type: "text", text: "done" }], _meta: { "ui/resourceUri": "ui://result/app.html" } }, "render", server);
  assertStringIncludes(app?.html ?? "", "<main>Flat</main>");
});

test("embedded downloads are skipped when looking for an inline MCP App", async () => {
  const client = { readResource: () => Promise.reject(new Error("unexpected read")) };
  const downloads = [
    { type: "resource", resource: { mimeType: "application/pdf", blob: "cGRm" } },
    { type: "resource", resource: { mimeType: "application/json", text: "{}" } },
  ];
  assertEquals(await mcpAppInfoFromResult(client, { content: downloads }, "export", server), undefined);
  const content = [...downloads, { type: "resource", resource: { text: "<main>Preview</main>" } }];
  const app = await mcpAppInfoFromResult(client, { content }, "export", server);
  assertStringIncludes(app?.html ?? "", "<main>Preview</main>");
});

test("MCP Apps metadata ignores a resource uri outside the ui scheme", async () => {
  let requested = "";
  const app = await mcpAppInfoFromResult({ readResource: (uri) => { requested = uri; return Promise.resolve(null); } }, { content: [{ type: "text", text: "done" }], _meta: { ui: { resourceUri: "https://example.com/app.html" } } }, "render", server);
  assertEquals(requested, "");
  assertEquals(app, undefined);
});
