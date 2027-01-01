import { decisionConfig, parseDecisionQuestions, requestDecisionBatch } from "../llm/decision";
import { GEMINI_DECISION_MODEL, type ChatSettings } from "../llm/settings";
import type { PluginDecisionModel, PluginDecisions } from "./types";

/** Parse the same bounded text-only request on both hosts. */
function parsePluginDecision(input: unknown, questions: unknown) {
  if (typeof input !== "string" || new TextEncoder().encode(JSON.stringify({ input, questions })).length > 32768) {
    throw new Error("Expected a text decision request up to 32 KiB");
  }
  const parsed = parseDecisionQuestions(questions);
  if (Object.keys(parsed).length > 64 || Object.values(parsed).some(q =>
    "criteria" in q && Object.keys(q.criteria).length > 255)) {
    throw new Error("Too many decision questions or criteria");
  }
  return { input, questions: parsed };
}

// Bind the provider to its public model ID. An old selection must not silently
// send data to a different service when the JEV routing setting changes.
export function createPluginDecisions(settings: ChatSettings): PluginDecisions {
  const available = () => {
    const options: PluginDecisionModel[] = [
      { id: GEMINI_DECISION_MODEL, label: "Gemini Decision 2", provider: "gemini" },
      settings.jevUseOpenRouter
        ? { id: "~typesafe/jev-latest", label: "JEV (OpenRouter)", provider: "openrouter" }
        : { id: "jev-latest", label: "JEV (TypeSafe)", provider: "jev" },
    ];
    return options.flatMap(model => {
      const config = decisionConfig(settings, model.provider === "gemini" ? model.id : "jev");
      return config.apiKey?.trim() ? [{ model, config }] : [];
    });
  };
  return {
    async listModels() {
      return available().map(({ model }) => model);
    },
    async requestDecisions({ modelId, input, questions, abortSignal }) {
      abortSignal?.throwIfAborted();
      const selected = available().find(option => option.model.id === modelId);
      if (!selected) throw new Error("Decision model unavailable");
      const parsed = parsePluginDecision(input, questions);
      try {
        const { answers } = await requestDecisionBatch(parsed.input, parsed.questions, selected.config, abortSignal);
        abortSignal?.throwIfAborted();
        return { answers };
      } catch {
        abortSignal?.throwIfAborted();
        throw new Error("Decision request failed");
      }
    },
  };
}
