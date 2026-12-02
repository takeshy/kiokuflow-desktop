import { test } from "vitest";
import { assertEquals } from "../testing/assert";
import { deduplicateEmptyNewChats, isEmptyNewChat, newSession, openNewChat } from "./chatHistory.ts";

test("chat history retains only one empty New chat", () => {
  const sessions = [
    { id: "newest", title: "New chat", messages: [] },
    { id: "used", title: "Question", messages: [{ role: "user" }] },
    { id: "older-empty", title: "New chat", messages: [] },
  ];

  assertEquals(
    deduplicateEmptyNewChats(sessions).map((session) => session.id),
    ["newest", "used"],
  );
  assertEquals(isEmptyNewChat(sessions[0]), true);
  assertEquals(isEmptyNewChat(sessions[1]), false);
});

test("new chats inherit only the active session's selected skills, including an empty selection", () => {
  assertEquals(newSession().activeSkillPaths, []);
  const previous = { ...newSession(), title: "Previous chat", activeSkillPaths: ["skills/review/SKILL.md"] };
  const other = { ...newSession(), title: "Other chat", activeSkillPaths: ["__builtin__/markdown/SKILL.md"] };
  const stored = { activeSessionId: previous.id, sessions: [other, previous] };
  const created = openNewChat(stored).sessions[0];
  assertEquals(created.activeSkillPaths, previous.activeSkillPaths);
  assertEquals(created.activeSkillPaths === previous.activeSkillPaths, false);
  assertEquals(created.messages, []);

  const staleDraft = { ...newSession(), activeSkillPaths: other.activeSkillPaths };
  for (const resetMcpServers of [false, true]) {
    for (const activeSkillPaths of [previous.activeSkillPaths, []]) {
      const next = openNewChat({
        activeSessionId: previous.id, sessions: [staleDraft, { ...previous, activeSkillPaths }],
      }, resetMcpServers);
      assertEquals(next.activeSessionId, staleDraft.id);
      assertEquals(next.sessions[0].activeSkillPaths, activeSkillPaths);
    }
  }
});

test("startup restores the selection even when the history limit omitted the last open chat", () => {
  const other = { ...newSession(), activeSkillPaths: ["__builtin__/markdown/SKILL.md"] };
  const stored = { activeSessionId: "pruned", lastSelectedSkillPaths: [], sessions: [other] };
  assertEquals(openNewChat(stored, true).sessions[0].activeSkillPaths, []);
});
