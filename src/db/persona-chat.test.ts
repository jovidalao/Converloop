import { describe, expect, it } from "vitest";
import {
  buildExchangeMessages,
  type ConversationParticipantMeta,
  memoryEligibleMembers,
  namedPersonaTranscript,
  parseParticipantSnapshot,
  replyEligibleMembers,
  validateParticipantIds,
} from "./persona-chat";

function member(
  id: string,
  position: number,
  patch: Partial<ConversationParticipantMeta> = {},
): ConversationParticipantMeta {
  return {
    conversationId: "c",
    personaAgentId: id,
    position,
    muted: 0,
    leftAt: null,
    snapshotJson: JSON.stringify({
      id,
      name: id[0].toUpperCase() + id.slice(1),
      icon: "●",
      description: `${id} description`,
      prompt: `${id} prompt`,
      accent: "",
      register: "casual",
      conversationPace: "balanced",
      edgeVoice: null,
      mimoVoice: null,
      speechRate: 0,
    }),
    memoryThroughMessageId: null,
    joinedAt: 1,
    ...patch,
  };
}

describe("persona chat rules", () => {
  const maya = member("maya", 0);
  const alex = member("alex", 1);

  it("keeps muted members in memory but out of reply routing", () => {
    expect(memoryEligibleMembers([{ ...maya, muted: 1 }, alex])).toHaveLength(
      2,
    );
    expect(replyEligibleMembers([{ ...maya, muted: 1 }, alex])).toEqual([alex]);
  });

  it("excludes left members from memory and reply routing", () => {
    expect(memoryEligibleMembers([{ ...maya, leftAt: 9 }, alex])).toEqual([
      alex,
    ]);
    expect(replyEligibleMembers([{ ...maya, leftAt: 9 }, alex])).toEqual([
      alex,
    ]);
  });

  it("requires one to four unique members and two for a group", () => {
    expect(validateParticipantIds(["maya"], false)).toEqual(["maya"]);
    expect(() => validateParticipantIds(["maya"], true)).toThrow(
      "Group chats require 2 to 4 personas",
    );
    expect(() => validateParticipantIds(["maya", "maya"], true)).toThrow(
      "Personas must be unique",
    );
    expect(() =>
      validateParticipantIds(["a", "b", "c", "d", "e"], true),
    ).toThrow("A conversation supports at most 4 personas");
  });

  it("keeps stable message order inside an exchange", () => {
    const rows = buildExchangeMessages({
      conversationId: "c",
      turnId: "t",
      userText: "Hi",
      displayText: null,
      primary: { personaId: "maya", text: "Hello" },
      secondary: { personaId: "alex", text: "Hey" },
      createdAt: 100,
    });
    expect(
      rows.map((row) => [row.senderType, row.personaAgentId, row.sortOrder]),
    ).toEqual([
      ["user", null, 1000],
      ["persona", "maya", 1001],
      ["persona", "alex", 1002],
    ]);
  });

  it("renders a named transcript and prefers display text for the user", () => {
    const rows = buildExchangeMessages({
      conversationId: "c",
      turnId: "t",
      userText: "expanded prompt",
      displayText: "/topic travel",
      primary: { personaId: "maya", text: "Hello" },
      secondary: { personaId: "alex", text: "Hey" },
      createdAt: 100,
    });
    expect(namedPersonaTranscript(rows, { maya: "Maya", alex: "Alex" })).toBe(
      "User: /topic travel\nMaya: Hello\nAlex: Hey",
    );
  });

  it("falls back safely when a participant snapshot is corrupt", () => {
    expect(parseParticipantSnapshot("not json", "missing")).toMatchObject({
      id: "missing",
      name: "Unknown persona",
      icon: "?",
    });
  });
});
