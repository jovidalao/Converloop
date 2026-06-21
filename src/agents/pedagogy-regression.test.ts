import { describe, expect, it } from "vitest";
import { applyEvidenceSignal, type EvidenceContext } from "../db/mastery-logic";
import type { GenerateOptions, ModelProvider } from "../providers/types";
import { type ConversationContext, converse } from "./conversation";
import { analyze, type TutorContext } from "./tutor";

function providerCapturing(
  calls: GenerateOptions[],
  output = "ok",
): ModelProvider {
  return {
    async generate(opts) {
      calls.push(opts);
      return output;
    },
    async stream(opts, onDelta) {
      calls.push(opts);
      onDelta(output);
      return output;
    },
  };
}

const conversationContext: ConversationContext = {
  nativeLanguage: "Chinese",
  targetLanguage: "English",
  level: "B1",
  profileSlice: "",
  experiencePreferences: "",
  comfortableItems: [],
  reviewItems: [
    {
      key: "gap:decline_request",
      label: "politely declining a request",
      type: "expression_gap",
      status: "known",
      example: "I can't do that.",
      notes: "I'm afraid I can't take that on right now.",
      retention: 0.4,
      dueScore: 0.8,
      practicePlan: {
        retrievalStage: "transfer",
        assistance: "none",
        contextStrategy: "new_scenario",
        reason: "known_decay",
      },
    },
  ],
  calibrationHint: "They currently produce short, simple sentences.",
  sessionAdjustments: "",
  summary: "",
  historyTurns: [],
  userInput: "Let's continue.",
};

describe("pedagogy regression contracts", () => {
  it.each([
    "A1",
    "B1",
    "C1",
  ])("keeps the configured CEFR level explicit for %s", async (level) => {
    const calls: GenerateOptions[] = [];
    await converse(
      providerCapturing(calls),
      { ...conversationContext, level },
      () => {},
    );
    const stable = calls[0].messages[0].content;
    expect(stable).toContain(`roughly ${level} level`);
    expect(stable).toContain("slightly stretch the user");
  });

  it("keeps review elicitation bounded and follows the code-owned transfer plan", async () => {
    const calls: GenerateOptions[] = [];
    await converse(providerCapturing(calls), conversationContext, () => {});
    const prompt = calls[0].messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n");
    expect(prompt).toContain("ONE (at most two)");
    expect(prompt).toContain("stage=transfer; help=none; vary=new_scenario");
    expect(prompt).toContain("Never provide more help than the plan requests");
  });

  it("requires stable key reuse and removes invented correct evidence", async () => {
    const calls: GenerateOptions[] = [];
    const output = JSON.stringify({
      is_correct: true,
      corrected: "I used the past tense.",
      natural: "I used the past tense.",
      issues: [],
      mastery_updates: [
        {
          key: "grammar:past_tense",
          label: "Past tense",
          type: "grammar",
          signal: "correct",
        },
        {
          key: "grammar:new_duplicate",
          label: "Past tense duplicate",
          type: "grammar",
          signal: "correct",
        },
      ],
      expression_gap: null,
      highlight: null,
    });
    const tutorContext: TutorContext = {
      nativeLanguage: "Chinese",
      targetLanguage: "English",
      level: "B1",
      experiencePreferences: "",
      ignoreCapitalizationIssues: false,
      ignorePunctuationIssues: false,
      weakList: [
        {
          key: "grammar:past_tense",
          label: "Past tense",
          type: "grammar",
          status: "learning",
        },
      ],
      keyHints: [
        {
          key: "grammar:past_tense",
          label: "Past tense",
          type: "grammar",
          status: "learning",
        },
      ],
      history: "",
      userInput: "I used the past tense.",
    };
    const result = await analyze(
      providerCapturing(calls, output),
      tutorContext,
    );
    expect(
      calls[0].messages
        .filter((message) => message.role === "system")
        .map((message) => message.content)
        .join("\n"),
    ).toContain("use that exact key");
    expect(
      result.analysis?.mastery_updates.map((update) => update.key),
    ).toEqual(["grammar:past_tense"]);
  });

  it("does not let a model-assisted answer cross the known threshold", () => {
    const assisted: EvidenceContext = {
      modality: "writing",
      assistance: "model",
      elicitation: "review_task",
      outcome: "correct",
    };
    expect(
      applyEvidenceSignal({ seenCount: 2, errorCount: 0 }, "correct", assisted),
    ).toMatchObject({ seenCount: 2, status: "learning" });
  });
});
