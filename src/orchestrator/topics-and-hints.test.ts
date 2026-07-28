import { describe, expect, it } from "vitest";
import { decodeTopicCache, profileLearningEntries } from "./topics-and-hints";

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
