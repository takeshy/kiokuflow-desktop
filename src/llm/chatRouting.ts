import type { ChatMessage } from "../lib/wailsBackend";
import { decisionConfig, requestDecisions, type DecisionQuestions } from "./decision";
import type { ChatSettings } from "./settings";

export interface RoutingCandidate {
  kind: "skill" | "server" | "knowledge";
  id: string;
  name: string;
  description: string;
}

/** Only metadata for eligible, additional capabilities is sent to Decisions. */
export async function chooseChatAdditions(
  settings: ChatSettings, candidates: RoutingCandidate[], recent: ChatMessage[], signal: AbortSignal,
): Promise<RoutingCandidate[]> {
  signal.throwIfAborted();
  if (!settings.chatRoutingEnabled || !candidates.length) return [];
  const config = decisionConfig(settings);
  if (!config.apiKey) return [];
  const questions: DecisionQuestions = {};
  const catalog = candidates.map(({ kind, name, description }, index) => {
    const id = `candidate_${index}`;
    questions[id] = { type: "boolean", instructions: `Select the ${kind} identified by ${id} if its described purpose matches the latest request or a necessary supporting step. Use recent messages to interpret follow-ups.` };
    return { id, kind, name, description };
  });
  const input = JSON.stringify({
    conversation: recent.slice(-3).map(({ role, content, attachedFiles }, index, visible) => ({
      role, content: index === visible.length - 1 ? content : content.slice(-1000),
      attachments: attachedFiles?.map(({ name, type }) => ({ name, type })),
    })),
    candidates: catalog,
  });
  try {
    const answers = await requestDecisions(input, questions, config, signal);
    return candidates.filter((_, index) => answers[catalog[index].id] === true);
  } catch (error) {
    signal.throwIfAborted();
    console.warn("Chat routing failed. Using the selected capabilities.", error);
    return [];
  }
}
