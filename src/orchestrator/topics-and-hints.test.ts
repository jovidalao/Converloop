import { describe, expect, it } from "vitest";
import { inputHintGenerationContextFingerprint } from "./shared";
import {
  decodeInputHintCache,
  decodeTopicCache,
  profileLearningEntries,
} from "./topics-and-hints";

describe("input hint cache", () => {
  it("requires the current reply fingerprint as well as the turn watermark", () => {
    const raw = JSON.stringify({
      version: 2,
      generationId: "generation-1",
      throughTurnId: "turn-1",
      contextFingerprint: "v2:reply-a",
      hints: ["回应问题 → The hardest part was ___."],
    });

    expect(decodeInputHintCache(raw, "turn-1", "v2:reply-a")).toEqual([
      "回应问题 → The hardest part was ___.",
    ]);
    expect(decodeInputHintCache(raw, "turn-1", "v2:reply-b")).toEqual([]);
    expect(decodeInputHintCache(raw, "turn-2", "v2:reply-a")).toEqual([]);
  });

  it("drops legacy and malformed cache entries", () => {
    expect(
      decodeInputHintCache(
        JSON.stringify({ throughTurnId: "turn-1", hints: ["legacy"] }),
        "turn-1",
        "v2:reply-a",
      ),
    ).toEqual([]);
    expect(decodeInputHintCache("not json", "turn-1", "v2:reply-a")).toEqual(
      [],
    );
  });

  it("fingerprints every transformed standalone prompt input and model selection", () => {
    const base = {
      sourceFingerprint: "v2:source",
      targetLanguage: "English",
      nativeLanguage: "Chinese",
      level: "B1",
      recentHistory: "User: hello\nPartner: hi",
      profileSlice: "## Learning goals\n- Speak naturally",
      pastMistakes: "- past tense",
      modelSelection: { providerType: "openai", model: "gpt-test" },
    };
    const fingerprint = inputHintGenerationContextFingerprint(base);

    expect(
      inputHintGenerationContextFingerprint({
        ...base,
        recentHistory: `${base.recentHistory}!`,
      }),
    ).not.toBe(fingerprint);
    expect(
      inputHintGenerationContextFingerprint({
        ...base,
        profileSlice: `${base.profileSlice}\n- Keep replies short`,
      }),
    ).not.toBe(fingerprint);
    expect(
      inputHintGenerationContextFingerprint({
        ...base,
        pastMistakes: "- articles",
      }),
    ).not.toBe(fingerprint);
    expect(
      inputHintGenerationContextFingerprint({
        ...base,
        modelSelection: { providerType: "openai", model: "gpt-other" },
      }),
    ).not.toBe(fingerprint);
  });
});

describe("learning-only topic recommendation helpers", () => {
  it("extracts only explicit entries from the requested profile section", () => {
    const profile = `# Learner Profile

## Learning goals
- Speak more confidently
- Use past tense accurately

## Practice preferences
### Conversation
- Keep replies short

## Working on
- A private transcript canary that must not become a goal
`;

    expect(profileLearningEntries(profile, "Learning goals")).toEqual([
      "Speak more confidently",
      "Use past tense accurately",
    ]);
    expect(profileLearningEntries(profile, "Practice preferences")).toEqual([
      "Keep replies short",
    ]);
  });

  it("invalidates cache entries when the learning signature changes", () => {
    const raw = JSON.stringify({
      version: 2,
      generatedAt: 1_000,
      signature: "v2:one",
      topics: ["Topic A"],
    });
    expect(decodeTopicCache(raw, "v2:two", 2_000)).toEqual({
      topics: [],
      stale: true,
    });
  });

  it("returns an expired same-context batch as stale for background refresh", () => {
    const raw = JSON.stringify({
      version: 2,
      generatedAt: 1,
      signature: "v2:same",
      topics: ["Topic A"],
    });
    expect(decodeTopicCache(raw, "v2:same", 7 * 24 * 60 * 60 * 1_000)).toEqual({
      topics: ["Topic A"],
      stale: true,
    });
  });

  it("rejects legacy and malformed cache payloads", () => {
    expect(decodeTopicCache('["legacy"]', "v2:same")).toEqual({
      topics: [],
      stale: true,
    });
    expect(decodeTopicCache("not-json", "v2:same")).toEqual({
      topics: [],
      stale: true,
    });
  });
});
