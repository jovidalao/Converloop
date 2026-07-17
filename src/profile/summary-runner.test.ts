import { describe, expect, it } from "vitest";
import type { PersonaChatMessage } from "../db/persona-chat";
import type { Turn } from "../db/schema";
import { pickFoldPersonaMessages, pickFoldTurns } from "./summary-runner";

function mkTurn(i: number, replyLen = 400): Turn {
  return {
    id: `t${i}`,
    createdAt: i,
    userInput: "",
    reply: "x".repeat(replyLen),
    analysisJson: null,
    conversationId: "c1",
    explainCount: 0,
    bilingualCount: 0,
    excludeFromContext: 0,
    displayText: null,
    copiedFromTurnId: null,
  };
}

describe("pickFoldTurns", () => {
  const turns = Array.from({ length: 10 }, (_, i) => mkTurn(i));

  it("very small budget: still keeps at least 6 turns (MIN_VERBATIM), folds only older ones", () => {
    const fold = pickFoldTurns(turns, 1);
    expect(fold.length).toBe(10 - 6); // fold the oldest 4 turns
    expect(fold.map((t) => t.id)).toEqual(["t0", "t1", "t2", "t3"]);
  });

  it("very large budget: no folding needed", () => {
    expect(pickFoldTurns(turns, 1_000_000)).toHaveLength(0);
  });

  it("fewer than 6 turns: no folding (entire window is within the keep range)", () => {
    expect(pickFoldTurns(turns.slice(0, 5), 1)).toHaveLength(0);
  });

  it("folded turns are always the oldest, kept turns always the newest (contiguous split)", () => {
    const fold = pickFoldTurns(turns, 1);
    const foldIds = new Set(fold.map((t) => t.id));
    // Keep set = most recent N turns, fold set = all remaining older turns; the two are disjoint and concatenate back to the original order.
    const keptIds = turns.filter((t) => !foldIds.has(t.id)).map((t) => t.id);
    expect(keptIds).toEqual(["t4", "t5", "t6", "t7", "t8", "t9"]);
  });
});

function personaMessages(turnNumber: number): PersonaChatMessage[] {
  const createdAt = turnNumber;
  const base = turnNumber * 10;
  return [
    {
      id: `u${turnNumber}`,
      conversationId: "c1",
      turnId: `t${turnNumber}`,
      senderType: "user",
      personaAgentId: null,
      content: `question ${turnNumber}`,
      displayText: null,
      excludeFromContext: 0,
      createdAt,
      sortOrder: base,
    },
    {
      id: `m${turnNumber}`,
      conversationId: "c1",
      turnId: `t${turnNumber}`,
      senderType: "persona",
      personaAgentId: "maya",
      content: "m".repeat(300),
      displayText: null,
      excludeFromContext: 0,
      createdAt,
      sortOrder: base + 1,
    },
    {
      id: `a${turnNumber}`,
      conversationId: "c1",
      turnId: `t${turnNumber}`,
      senderType: "persona",
      personaAgentId: "alex",
      content: "a".repeat(300),
      displayText: null,
      excludeFromContext: 0,
      createdAt,
      sortOrder: base + 2,
    },
  ];
}

describe("pickFoldPersonaMessages", () => {
  it("folds whole exchanges and keeps every persona reply in the folded batch", () => {
    const messages = Array.from({ length: 10 }, (_, index) =>
      personaMessages(index),
    ).flat();
    const fold = pickFoldPersonaMessages(
      messages,
      { maya: "Maya", alex: "Alex" },
      1,
    );

    expect(new Set(fold.map((message) => message.turnId))).toEqual(
      new Set(["t0", "t1", "t2", "t3"]),
    );
    expect(
      fold.filter((message) => message.personaAgentId === "alex"),
    ).toHaveLength(4);
  });
});
