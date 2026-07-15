import { describe, expect, it } from "vitest";
import type { GenerateOptions, ModelProvider } from "../providers/types";
import { type ConversationContext, converse } from "./conversation";

const base: ConversationContext = {
  nativeLanguage: "Chinese",
  targetLanguage: "English",
  level: "B1",
  profileSlice: "The learner enjoys hiking.",
  experiencePreferences: "",
  comfortableItems: [],
  reviewItems: [],
  calibrationHint: "",
  sessionAdjustments: "",
  summary: "",
  historyTurns: [],
  userInput: "What would you do?",
  persona: {
    id: "alex",
    name: "Alex",
    description: "Curious and direct",
    prompt: "Challenge ideas kindly and ask precise follow-up questions.",
    accent: "British English",
    register: "casual",
    conversationPace: "brisk",
    relationshipMemory: "## Shared context\n- We discussed changing careers.",
  },
  groupMembers: ["Maya — warm", "Alex — curious"],
  namedHistory:
    "User: I might change careers.\nMaya: What attracts you to the new field?",
};

function capture(calls: GenerateOptions[]): ModelProvider {
  return {
    async generate() {
      throw new Error("not used");
    },
    async stream(opts, onDelta) {
      calls.push(opts);
      onDelta("ok");
      return "ok";
    },
  };
}

describe("persona conversation prompt", () => {
  it("injects identity, relationship memory and named group history", async () => {
    const calls: GenerateOptions[] = [];
    await converse(capture(calls), base, () => {});

    const system = calls[0].messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n\n");
    expect(system).toContain("You are Alex");
    expect(system).toContain("Challenge ideas kindly");
    expect(system).toContain("British English");
    expect(system).toContain("changing careers");
    expect(system).toContain("Maya: What attracts you");
    expect(system).toContain("Maya — warm");
    expect(
      calls[0].messages.filter((message) => message.role === "user"),
    ).toEqual([{ role: "user", content: "What would you do?" }]);
  });

  it("tells a secondary speaker to avoid repetition", async () => {
    const calls: GenerateOptions[] = [];
    await converse(
      capture(calls),
      {
        ...base,
        responseRole: {
          kind: "secondary",
          primaryName: "Maya",
          primaryReply: "I would try a small weekend project first.",
        },
      },
      () => {},
    );

    const prompt = calls[0].messages
      .map((message) => message.content)
      .join("\n");
    expect(prompt).toContain("secondary speaker");
    expect(prompt).toContain("I would try a small weekend project first.");
    expect(prompt).toContain("Do not repeat");
  });
});
