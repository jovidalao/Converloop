import { describe, expect, it } from "vitest";
import {
  conversationHistoryThroughTurn,
  editMessagePosition,
  splitConversationAtTurn,
} from "./conversation-edit";

const turns = [
  { id: "a", userText: "first" },
  { id: "b", userText: "second" },
  { id: "c", userText: "third" },
];

describe("editMessagePosition", () => {
  it("edits the final user-authored turn directly", () => {
    expect(editMessagePosition(turns, "c")).toBe("latest");
  });

  it("requires a destination choice for an earlier turn", () => {
    expect(editMessagePosition(turns, "b")).toBe("earlier");
  });

  it("does not expose editing for app-authored turns", () => {
    expect(
      editMessagePosition(
        [...turns, { id: "kickoff", userText: "" }],
        "kickoff",
      ),
    ).toBe("unavailable");
  });

  it("treats a user turn before a newer app turn as earlier", () => {
    expect(
      editMessagePosition([...turns, { id: "kickoff", userText: "" }], "c"),
    ).toBe("earlier");
  });

  it("returns unavailable for a stale turn id", () => {
    expect(editMessagePosition(turns, "missing")).toBe("unavailable");
  });
});

describe("splitConversationAtTurn", () => {
  it("returns the history before the target and the destructive suffix", () => {
    expect(splitConversationAtTurn(turns, "b")).toEqual({
      before: [turns[0]],
      fromTarget: [turns[1], turns[2]],
    });
  });

  it("uses array order instead of timestamps, so equal timestamps are safe", () => {
    const tied = [
      { id: "a", createdAt: 100 },
      { id: "b", createdAt: 100 },
      { id: "c", createdAt: 100 },
    ];
    expect(splitConversationAtTurn(tied, "b")).toEqual({
      before: [tied[0]],
      fromTarget: [tied[1], tied[2]],
    });
  });

  it("returns null for a target outside the conversation", () => {
    expect(splitConversationAtTurn(turns, "missing")).toBeNull();
  });
});

describe("conversationHistoryThroughTurn", () => {
  it("scopes a contextual message action through the selected exchange", () => {
    expect(conversationHistoryThroughTurn(turns, "b")).toEqual([
      turns[0],
      turns[1],
    ]);
  });

  it("keeps full history for a legacy session-scoped action", () => {
    expect(conversationHistoryThroughTurn(turns, null)).toEqual(turns);
  });

  it("rejects a stale message id instead of leaking the full conversation", () => {
    expect(conversationHistoryThroughTurn(turns, "missing")).toBeNull();
  });
});
