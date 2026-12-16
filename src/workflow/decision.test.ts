import { afterEach, expect, test, vi } from "vitest";
import { defaultChatSettings, loadChatSettings } from "../llm/settings";
import { chooseChatAdditions } from "../llm/chatRouting";
import { parseWorkflowFile } from "./parser";
import { executeWorkflow } from "./executor";

const settings = { ...defaultChatSettings, jevApiKey: "test-key", chatRoutingEnabled: true };
afterEach(() => vi.unstubAllGlobals());

function mockDecisions(answers: Record<string, unknown>) {
  const call = vi.fn(async () => ({ status: 200, headers: {}, body: JSON.stringify({ answers }) }));
  vi.stubGlobal("window", { go: { main: { App: { ExternalHTTPRequest: call } } } });
  return call;
}

test.each([
  [{ prompt: "Classify", decisionType: "choice", criteria: { later: "Later", now: "Immediate" }, branches: { now: "yes", later: "no" } },
    { decision: { type: "choice", choice: "now" } }, "now", "yes"],
  [{ prompt: "Relevant?", decisionType: "score", criteria: ["No", "Some", "Yes"], threshold: 1, trueNext: "yes", falseNext: "no" },
    { decision: { type: "score", score: 0.5 } }, 0.5, "no"],
  [{ prompt: "Relevant?", trueNext: "yes", falseNext: "no" }, { decision: { type: "choice", choice: "true" } }, "true", "yes"],
  [{ decisionType: "batch", questions: { probability: { type: "noul", instructions: "Estimate relevance" } }, next: "yes" },
    { probability: { type: "noul", noul: 0.7 } }, '{"probability":0.7}', "yes"],
] as const)("executes a typed decision and follows its route", async (definition, answers, expected, route) => {
  const call = mockDecisions(answers);
  const nodes = [
    { id: "judge", type: "decision", input: "document", saveTo: "answer", ...definition },
    { id: "yes", type: "set", name: "route", value: "yes", next: "end" },
    { id: "no", type: "set", name: "route", value: "no", next: "end" },
  ];
  const workflow = parseWorkflowFile(JSON.stringify({ nodes }), "classify.workflow.yaml");
  const run = await executeWorkflow(workflow, "classify.workflow.yaml", { chatSettings: settings });
  expect(run.status, run.error).toBe("completed");
  expect(run.variables).toMatchObject({ answer: expected, route });
  expect(call).toHaveBeenCalledTimes(1);
  expect(call).toHaveBeenCalledWith(expect.objectContaining({ url: "https://api.typesafe.ai/v1/systemone", body: expect.stringContaining('"state":"document"') }));
});

test("routing upgrades a saved Gemini Decision 1 selection", async () => {
  const saved = loadChatSettings({ getItem: () => '{"decisionModel":"gemini-decision-1","chatRoutingEnabled":true}' });
  expect(saved.decisionModel).toBe("gemini-decision-2");
  const call = mockDecisions({ candidate_0: { type: "choice", choice: "true" } });
  const candidate = { kind: "skill" as const, id: "notes", name: "Notes", description: "Organize notes" };
  const selected = await chooseChatAdditions({ ...saved, provider: "gemini", apiKey: "gemini-key" },
    [candidate], [], new AbortController().signal);
  expect(selected).toEqual([candidate]);
  expect(call).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining('"model":"gemini-decision-2"') }));
});

test.each([
  ["gemini-decision-1", 0],
  ["gemini-decision-2", 1],
] as const)("workflow model %s uses Gemini Decision 2 and accepts noul = %i", async (model, noul) => {
  const call = mockDecisions({ decision: { type: "noul", noul } });
  const nodes = [{ id: "judge", type: "decision", model, input: "document", prompt: "Relevant?",
    decisionType: "noul", saveTo: "answer", trueNext: "end", falseNext: "end" }];
  const workflow = parseWorkflowFile(JSON.stringify({ nodes }), "classify.workflow.yaml");
  const run = await executeWorkflow(workflow, "classify.workflow.yaml", {
    chatSettings: { ...settings, provider: "gemini", apiKey: "gemini-key" },
  });
  expect(run.status, run.error).toBe("completed");
  expect(run.variables.answer).toBe(noul);
  expect(call).toHaveBeenCalledWith(expect.objectContaining({
    url: "https://generativelanguage.googleapis.com/v1beta/decisions",
    headers: expect.objectContaining({ "x-goog-api-key": "gemini-key" }),
    body: expect.stringContaining('"model":"gemini-decision-2"'),
  }));
});

test("routing sends only visible context and adds only positively selected candidates", async () => {
  const call = mockDecisions({ candidate_0: { type: "choice", choice: "true" }, candidate_1: { type: "choice", choice: "false" } });
  const candidates = [{ kind: "skill", id: "notes", name: "Notes", description: "Organize notes" },
    { kind: "server", id: "other", name: "Other", description: "Weather" }] as const;
  const message = { role: "user" as const, content: "expanded private file text", draftContent: "/organize this", promptText: "hidden file contents",
    attachedFiles: [{ type: "text" as const, name: "file.md", path: "path/file.md", content: "private contents" }] };
  const signal = new AbortController().signal;
  expect(await chooseChatAdditions({ ...settings, chatRoutingEnabled: false }, [...candidates], [message], signal)).toEqual([]);
  expect(call).not.toHaveBeenCalled();
  expect(await chooseChatAdditions(settings, [...candidates], [message], signal)).toEqual([candidates[0]]);
  const request = JSON.stringify(call.mock.calls);
  expect(request).toContain("file.md");
  expect(request).toContain("/organize this");
  expect(request).not.toMatch(/expanded private file text|hidden file contents|private contents|path\/file/);
});

test.each([
  [{ decisionType: "batch" }, "Batch decisions require questions."],
  [{ decisionType: "batch", questions: "{not json" }, "Decision questions must be valid JSON"],
  [{ decisionType: "score", criteria: "[oops", trueNext: "end", falseNext: "end" }, "Decision criteria must be valid JSON"],
] as const)("reports a missing or invalid decision definition by name", async (definition, message) => {
  const call = mockDecisions({});
  const nodes = [{ id: "judge", type: "decision", input: "document", saveTo: "answer", next: "end", ...definition }];
  const workflow = parseWorkflowFile(JSON.stringify({ nodes }), "classify.workflow.yaml");
  const run = await executeWorkflow(workflow, "classify.workflow.yaml", { chatSettings: settings });
  expect(run.status).toBe("error");
  expect(run.error).toContain(message);
  expect(call).not.toHaveBeenCalled();
});

test("routing bounds the validated catalog and maps selections to their original candidates", async () => {
  const candidates = Array.from({length: 205}, (_, i) => ({
    kind: "skill" as const, id: String(i), name: "Skill " + i, description: "Public metadata",
  }));
  Object.assign(candidates[0], { description: true });
  const answers = Object.fromEntries(Array.from({length: 200}, (_, i) => [
    "candidate_" + i, {type: "choice", choice: i === 199 ? "true" : "false"},
  ]));
  const call = mockDecisions(answers);
  expect(await chooseChatAdditions(settings, candidates, [], new AbortController().signal)).toEqual([candidates[200]]);
  expect(JSON.stringify(call.mock.calls)).not.toMatch(/Skill 201|candidate_200/);
});
