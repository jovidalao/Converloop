import { describe, expect, it } from "vitest";
import type { ReplyIdeasGuide } from "../agents/reply-ideas";
import { decodeReplyIdeasCache } from "./reply-ideas";

const guide: ReplyIdeasGuide = {
  situationSummary: "先回答对方的问题，再选一个方向自然展开。",
  directions: [
    {
      title: "直接回答",
      guidance: "先给出简短答案，再补一个相关细节。",
      example: "The hardest part was ___.",
      phrases: [
        { expression: "The hardest part was ___", usage: "直接回答难点。" },
        { expression: "What helped was ___", usage: "补充解决方式。" },
      ],
    },
    {
      title: "比较经历",
      guidance: "回答之后，邀请对方比较彼此的经历。",
      example: "Mine was ___ — was yours similar?",
      phrases: [
        { expression: "Mine was ___", usage: "介绍自己的情况。" },
        { expression: "Was yours similar?", usage: "邀请对方比较。" },
      ],
    },
    {
      title: "追问细节",
      guidance: "简短回应后，追问对方刚才提到的具体部分。",
      example: "I found ___ difficult. How did you handle it?",
      phrases: [
        { expression: "I found ___ difficult", usage: "说明困难点。" },
        { expression: "How did you handle it?", usage: "追问处理方式。" },
      ],
    },
  ],
};

const expected = {
  conversationId: "conversation-1",
  throughTurnId: "turn-2",
  anchorHint: "直接回答 → The hardest part was ___.",
  inputHintFingerprint: "v2:hint-abc",
  contextFingerprint: "v1:abc",
};

function envelope(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    generationId: "generation-1",
    generatedAt: 123,
    ...expected,
    guide,
    ...overrides,
  });
}

describe("decodeReplyIdeasCache", () => {
  it("returns a valid guide only for the exact hint and context snapshot", () => {
    expect(decodeReplyIdeasCache(envelope(), expected)).toEqual(guide);
  });

  it("invalidates an old watermark, hint, fingerprint, or schema", () => {
    expect(
      decodeReplyIdeasCache(envelope({ throughTurnId: "turn-1" }), expected),
    ).toBeNull();
    expect(
      decodeReplyIdeasCache(envelope({ anchorHint: "another hint" }), expected),
    ).toBeNull();
    expect(
      decodeReplyIdeasCache(
        envelope({ inputHintFingerprint: "v2:hint-old" }),
        expected,
      ),
    ).toBeNull();
    expect(
      decodeReplyIdeasCache(
        envelope({ contextFingerprint: "v1:old" }),
        expected,
      ),
    ).toBeNull();
    expect(
      decodeReplyIdeasCache(envelope({ guide: { directions: [] } }), expected),
    ).toBeNull();
    expect(decodeReplyIdeasCache("not json", expected)).toBeNull();
  });
});
