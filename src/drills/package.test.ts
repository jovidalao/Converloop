import { describe, expect, it } from "vitest";
import { parseDrillDocument } from "./format";
import { buildTrainingPackage, parseTrainingImport } from "./package";
import type { DrillRecord } from "./store";

const SOURCE = `---
format: converloop/drill@1
name: Useful translation
description: Translate useful sentences.
interaction: chat
setup: topic
grading: tutor
mastery: production
hints: off
autoSpeak: never
---

# Task

Give one {{setup}} sentence to translate.

# Opening

Give the first sentence.
`;

function record(): DrillRecord {
  const parsed = parseDrillDocument(SOURCE);
  if (!parsed.ok) throw new Error(parsed.errors.join(" "));
  return {
    id: "custom:translation",
    builtIn: false,
    enabled: true,
    sourceMd: SOURCE,
    def: parsed.def,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe("canonical training packages", () => {
  it("round-trips desktop behavior and preserves the reviewed document", () => {
    const exported = buildTrainingPackage(record());
    const json = JSON.parse(exported) as Record<string, unknown>;
    expect(json.format).toBe("converloop/training@1");

    const [candidate] = parseTrainingImport(exported);
    expect(candidate.sourceFormat).toBe("canonical");
    expect(candidate.sourceMd).toBe(SOURCE);
    expect(candidate.def).toMatchObject({
      interaction: "chat",
      setup: "topic",
      grading: "tutor",
      mastery: "production",
      autoSpeak: "never",
    });
  });

  it("continues to accept a raw legacy desktop drill", () => {
    const [candidate] = parseTrainingImport(SOURCE);
    expect(candidate.sourceFormat).toBe("desktop-legacy");
    expect(candidate.def.name).toBe("Useful translation");
  });

  it("imports every drill from an iOS v2 package into reviewable desktop documents", () => {
    const pkg = JSON.stringify({
      type: "converloop.package",
      version: 2,
      agents: [
        {
          name: "Audio drill",
          description: "Type what you hear.",
          prompt: "fallback",
          kind: "drill",
          source_markdown: JSON.stringify({
            version: 2,
            name: "Audio drill",
            summary: "Type what you hear.",
            persona:
              "Run a dictation. Ask the learner to type exactly what they hear.",
            opening: "Give the first sentence.",
            autoSpeak: "always",
            speakLastLineOnly: true,
            hideAssistantReplies: true,
            showsReplyHint: false,
            correctsLearnerReplies: true,
          }),
        },
        {
          name: "Observer ignored",
          description: "Not a drill",
          prompt: "Observe",
          kind: "observer",
        },
      ],
    });

    const candidates = parseTrainingImport(pkg);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].sourceFormat).toBe("ios-v2");
    expect(candidates[0].def).toMatchObject({
      interaction: "say-hidden",
      grading: "standard-answer",
      mastery: "listening",
      autoSpeak: "always",
      speakTarget: "last-line",
    });
    expect(parseDrillDocument(candidates[0].sourceMd).ok).toBe(true);
  });

  it("rejects packages without a usable training prompt", () => {
    const pkg = JSON.stringify({
      type: "converloop.package",
      version: 2,
      agents: [
        {
          name: "Broken drill",
          description: "Broken",
          prompt: "",
          kind: "drill",
          source_markdown: "{}",
        },
      ],
    });
    expect(() => parseTrainingImport(pkg)).toThrow("has no prompt");
  });
});
