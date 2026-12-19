import type { ChatMessage } from "../lib/wailsBackend";
import type { CLIType } from "./settings";
import type { OntologyRequest } from "../ontology/ontology-files";

export interface ChatDraftRequest {
  id: number;
  text: string;
  ontology?: OntologyRequest;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  cliSessionIds: Partial<Record<CLIType, string>>;
  googleSearchHistory?: boolean;
  activeSkillPaths: string[];
  dismissedContextSkillPaths: string[];
  activeOkfBundleIds: string[];
  activeMcpServerNames: string[] | null;
  createdAt: number;
  updatedAt: number;
}

export interface StoredChatHistory {
  activeSessionId: string;
  lastSelectedSkillPaths?: string[];
  sessions: ChatSession[];
}

export interface EmptyChatCandidate {
  title: string;
  messages: unknown[];
}

export function isEmptyNewChat(session: EmptyChatCandidate): boolean {
  return session.title === "New chat" && session.messages.length === 0;
}

/** Keeps the newest (first) empty draft and removes accumulated duplicates. */
export function deduplicateEmptyNewChats<T extends EmptyChatCandidate>(
  sessions: T[],
): T[] {
  let keptEmpty = false;
  return sessions.filter((session) => {
    if (!isEmptyNewChat(session)) return true;
    if (keptEmpty) return false;
    keptEmpty = true;
    return true;
  });
}

export function sessionID(): string {
  return globalThis.crypto?.randomUUID?.() ??
    `chat-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function newSession(messages: ChatMessage[] = [], activeSkillPaths: string[] = []): ChatSession {
  const now = Date.now();
  return {
    id: sessionID(),
    title: "New chat",
    messages,
    cliSessionIds: {},
    activeSkillPaths: [...activeSkillPaths],
    dismissedContextSkillPaths: [],
    activeOkfBundleIds: [],
    activeMcpServerNames: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function openNewChat(stored: StoredChatHistory, resetMcpServers = false): StoredChatHistory {
  const previous = stored.sessions.find(session => session.id === stored.activeSessionId);
  const paths = previous?.activeSkillPaths ?? stored.lastSelectedSkillPaths ?? stored.sessions[0]?.activeSkillPaths ?? [];
  const sessions = deduplicateEmptyNewChats(stored.sessions);
  const existing = sessions.find(isEmptyNewChat);
  const draft = existing ? {
    ...existing,
    activeSkillPaths: [...paths],
    dismissedContextSkillPaths: existing.id === previous?.id ? existing.dismissedContextSkillPaths : [],
    activeMcpServerNames: resetMcpServers ? [] : existing.activeMcpServerNames,
    updatedAt: Date.now(),
  } : newSession([], paths);
  return { activeSessionId: draft.id, sessions: [draft, ...sessions.filter(session => session.id !== draft.id)] };
}
