import { afterEach, expect, test, vi } from "vitest";
import { defaultChatSettings } from "../llm/settings";
import { createPluginAPI } from "./api";
import { createPluginDecisions } from "./decisions";

const modelId = "jev-latest";
const api = createPluginDecisions({ ...defaultChatSettings, jevUseOpenRouter: false, jevApiKey: "test-credential" });
const args = { modelId, input: "Bread", questions: {
  category: { type: "choice" as const, instructions: "Classify", criteria: { food: "Food", other: "Other" } },
} };
afterEach(() => vi.unstubAllGlobals());

test("the decisions permission is independent of chat and returns public model details", async () => {
  const callbacks = {
    onRegisterView() {}, onRegisterSettingsTab() {}, onRegisterSlashCommand() {}, decisions: api,
  };
  expect(createPluginAPI("book", "en", ["llm", "gemini"], callbacks).decisions).toBeUndefined();
  expect(createPluginAPI("legacy", "en", undefined, callbacks).decisions).toBeUndefined();
  const plugin = createPluginAPI("book", "en", ["decisions"], callbacks);
  expect(plugin.llm).toBeUndefined();
  expect(await plugin.decisions?.listModels()).toEqual([{ id: modelId, label: "JEV (TypeSafe)", provider: "jev" }]);
  expect(await createPluginDecisions(defaultChatSettings).listModels()).toEqual([]);
  const rerouted = createPluginDecisions({ ...defaultChatSettings, jevApiKey: "test-credential", jevUseOpenRouter: true });
  await expect(rerouted.requestDecisions(args)).rejects.toThrow("unavailable");
});

test("only approved models, typed answers and requested fields cross the plugin boundary", async () => {
  const call = vi.fn(async () => ({ status: 200, headers: {}, body: JSON.stringify({ answers: {
    category: { type: "choice", choice: "food", confidence: 0.9, probabilities: { food: 0.9, invalid: 1 }, extra: "private" },
    score: { type: "score", score: 1 }, chance: { type: "noul", noul: 0.6 }, extra: "private",
  } }) }));
  vi.stubGlobal("window", { go: { main: { App: { ExternalHTTPRequest: call } } } });
  await expect(api.requestDecisions({ ...args, modelId: "unknown" })).rejects.toThrow();
  await expect(api.requestDecisions({ ...args, input: "あ".repeat(12000) })).rejects.toThrow();
  await expect(api.requestDecisions({ ...args, questions: {} })).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
  const result = await api.requestDecisions({ ...args, questions: {
    ...args.questions,
    score: { type: "score", instructions: "Score", criteria: ["Low", "High"] },
    chance: { type: "noul", instructions: "Likelihood" },
  } });
  expect(result).toEqual({ answers: {
    category: { type: "choice", choice: "food", confidence: 0.9, probabilities: { food: 0.9 } },
    score: { type: "score", score: 1 }, chance: { type: "noul", noul: 0.6 },
  } });
  expect(call).toHaveBeenCalledTimes(1);
  const controller = new AbortController();
  controller.abort();
  await expect(api.requestDecisions({ ...args, abortSignal: controller.signal })).rejects.toThrow();
  expect(call).toHaveBeenCalledTimes(1);
  call.mockRejectedValueOnce(new Error("test-credential"));
  await expect(api.requestDecisions(args)).rejects.toThrow(/^Decision request failed$/);
});
