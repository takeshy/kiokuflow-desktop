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
  const eligible = candidates.filter(item => item && typeof item.name === "string" &&
    item.name.trim() && typeof item.description === "string").slice(0, 200);
  if (!eligible.length) return [];
  const catalog = eligible.map(({ kind, name, description }, index) => {
    const id = `candidate_${index}`;
    questions[id] = { type: "boolean", instructions: `Select the ${kind} identified by ${id} if its described purpose matches the latest request or a necessary supporting step. Use recent messages to interpret follow-ups.` };
    return { id, kind, name: name.slice(0, 150), description: description.slice(0, 500) };
  });
  const input = JSON.stringify({
    conversation: recent.slice(-3).map(({ role, draftContent, content, attachedFiles }, index, visible) => ({
      role,
      // Older user turns can display an expanded {content} template. Only new
      // turns carry a separate, unexpanded routing input.
      content: (role === "user" ? draftContent ?? "" : content).slice(0, index === visible.length - 1 ? 4000 : 1000),
      attachments: attachedFiles?.slice(0, 25).map(({ name, type }) => ({ name: name.slice(0, 150), type })),
    })),
    candidates: catalog,
  });
  try {
    const answers = await requestDecisions(input, questions, config, signal);
    return eligible.filter((_, index) => answers[catalog[index].id] === true);
  } catch (error) {
    signal.throwIfAborted();
    console.warn("Chat routing failed. Using the selected capabilities.", error);
    return [];
  }
}
