import { afterEach, expect, test, vi } from "vitest";
import { savedSearchProviders, searchWeb } from "./externalSearch";
import { defaultChatSettings } from "./settings";
import type { ExternalHTTPRequest } from "../lib/wailsBackend";

const settings = { ...defaultChatSettings, tavilyApiKey: "tv-secret", braveApiKey: "br-secret" };
afterEach(() => vi.unstubAllGlobals());

test("only the selected service receives the search query and its own credential", async () => {
  const request = vi.fn(async ({method}: ExternalHTTPRequest) => {
    const results = [
      { url: "javascript:alert(1)" },
      ...Array.from({length: 8}, (_, i) => ({ title: "Test", url: "https://example.org/" + i, content: "tv-secret", description: "br-secret" })),
    ];
    return {status: 200, body: JSON.stringify(method === "POST" ? { results } : { web: { results } })};
  });
  vi.stubGlobal("window", { go: {main: {App: {ExternalHTTPRequest: request}}} });
  for (const id of ["tavily", "brave"] as const) {
    const { results } = await searchWeb(settings, id, "雪 & ice", new AbortController().signal);
    expect(results).toHaveLength(5);
    expect(results[0]).toEqual({title: "Test", url: "https://example.org/0", snippet: "[redacted]"});
  }
  const [[tavily],[brave]] = request.mock.calls;
  expect(tavily.url).toBe("https://api.tavily.com/search");
  expect(JSON.parse(tavily.body!)).toMatchObject({query: "雪 & ice", max_results: 5});
  expect(tavily.headers?.Authorization).toBe("Bearer tv-secret");
  expect(JSON.stringify(tavily)).not.toContain("br-secret");
  expect(new URL(brave.url).hostname).toBe("api.search.brave.com");
  expect(new URL(brave.url).searchParams.get("q")).toBe("雪 & ice");
  expect(brave.headers?.["X-Subscription-Token"]).toBe("br-secret");
  expect(JSON.stringify(brave)).not.toContain("tv-secret");
});

test("locked, cancelled and empty searches do not run, and failures do not echo keys", async () => {
  const request = vi.fn().mockResolvedValue({ status: 401, body: "tv-secret" });
  vi.stubGlobal("window", {go:{main:{App:{ExternalHTTPRequest:request}}}});
  const signal = new AbortController().signal;
  const locked = {...defaultChatSettings, encryptedCredentials: { '["braveApiKey"]': "cipher" }};
  expect(savedSearchProviders(locked)).toEqual(["brave"]);
  await expect(searchWeb(locked, "brave", "hello", signal)).rejects.toThrow("unlock");
  await expect(searchWeb(settings, "brave", " ", signal)).rejects.toThrow("query");
  await expect(searchWeb(settings, "tavily", "hello", AbortSignal.abort())).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  await expect(searchWeb(settings, "tavily", "hello", signal)).rejects.toThrow(/^Tavily HTTP 401$/);
});
