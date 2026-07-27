import { describe, expect, it } from "vitest";
import type { Turn } from "./schema";
import {
  formatTurns,
  parseTurnFeedback,
  serializeTurnFeedback,
  toHistoryTurns,
  visibleTurnInput,
} from "./turns";

function turnFixture(overrides: Partial<Turn> = {}): Turn {
  return {
    id: "turn-1",
    createdAt: 1,
    userInput: "Hello",
    reply: "Hi!",
    analysisJson: null,
    conversationId: "conversation-1",
    explainCount: 0,
    bilingualCount: 0,
    excludeFromContext: 0,
    displayText: null,
    origin: "user_authored",
    internalInstruction: null,
    copiedFromTurnId: null,
    ...overrides,
  };
}

describe("turn feedback serialization", () => {
  it("round-trips prose fallback", () => {
    const json = serializeTurnFeedback(
      null,
      "【总评】有误\n【改正句】Hi",
      "schema: issues.0.category invalid",
    );
    expect(json).toBeTruthy();
    const parsed = parseTurnFeedback(json);
    expect(parsed.analysis).toBeNull();
    expect(parsed.prose).toContain("【总评】");
    expect(parsed.diagnostic).toContain("issues.0.category");
  });

  it("structured analysis takes precedence over prose arg", () => {
    const json = serializeTurnFeedback(
      {
        is_correct: true,
        corrected: "ok",
        natural: "ok",
        issues: [],
        mastery_updates: [],
        expression_gap: null,
      },
      "ignored",
    );
    expect(parseTurnFeedback(json).prose).toBeNull();
    expect(parseTurnFeedback(json).diagnostic).toBeNull();
    expect(parseTurnFeedback(json).analysis?.is_correct).toBe(true);
  });
});

describe("turn provenance serialization", () => {
  it("uses visible prompt-command text and never replays its internal instruction", () => {
    const canary = "CANARY_INTERNAL_INSTRUCTION_DO_NOT_REPLAY";
    const promptTurn = turnFixture({
      userInput: "/topic databases",
      displayText: "/topic databases",
      origin: "prompt_command",
      internalInstruction: canary,
      reply: "Let's talk about databases.",
    });

    expect(visibleTurnInput(promptTurn)).toBe("/topic databases");
    expect(formatTurns([promptTurn])).toContain("User: /topic databases");
    expect(formatTurns([promptTurn])).not.toContain(canary);
    expect(toHistoryTurns([promptTurn])).toEqual([
      {
        user: "/topic databases",
        reply: "Let's talk about databases.",
      },
    ]);
  });

  it("fails closed to displayText for a legacy imported macro row", () => {
    const row = turnFixture({
      userInput: "expanded secret instruction",
      displayText: "/learn conditionals",
      origin: "prompt_command",
      internalInstruction: "expanded secret instruction",
    });
    expect(visibleTurnInput(row)).toBe("/learn conditionals");
    expect(formatTurns([row])).not.toContain("expanded secret instruction");
  });

  it("serializes training/system openings as partner-only history", () => {
    const kickoff = turnFixture({
      userInput: "",
      reply: "Tell me what you hear.",
      origin: "training_kickoff",
      internalInstruction: "hidden drill rules",
    });
    expect(formatTurns([kickoff])).toBe("Partner: Tell me what you hear.");
    expect(formatTurns([kickoff])).not.toContain("hidden drill rules");
    expect(toHistoryTurns([kickoff])[0]?.user).toBe("");
  });
});
