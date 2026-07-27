import { describe, expect, it } from "vitest";
import {
  filterPlaybackSentences,
  MAX_DICTATION_WORDS,
  playbackSentenceKey,
  playbackWordCount,
  segmentPlaybackSentences,
  toPlaybackPlainText,
} from "./playback-sentence-filter";

const english = {
  targetLanguage: "English",
  nativeLanguage: "Chinese",
} as const;

describe("playback sentence filtering", () => {
  it("uses one sentence splitter for Latin and unspaced CJK punctuation", () => {
    expect(
      segmentPlaybackSentences(
        "I enjoyed the walk. We should go again!",
        "English",
      ),
    ).toEqual(["I enjoyed the walk.", "We should go again!"]);
    expect(
      segmentPlaybackSentences(
        "我今天去了市场。我们明天再一起去吧！",
        "Chinese",
      ),
    ).toEqual(["我今天去了市场。", "我们明天再一起去吧！"]);
  });

  it("keeps readable Markdown labels while removing presentation syntax", () => {
    expect(
      toPlaybackPlainText(
        "## Try this\n- Read [the guide](https://example.com) with `focus`.",
      ),
    ).toBe("Try this Read the guide with focus.");
  });

  it("requires at least three target-language words", () => {
    expect(
      filterPlaybackSentences("Sounds good!", {
        ...english,
        purpose: "listening",
      }),
    ).toEqual([]);
    expect(
      filterPlaybackSentences("That sounds good!", {
        ...english,
        purpose: "listening",
      }).map((item) => item.text),
    ).toEqual(["That sounds good!"]);
  });

  it("rejects URLs, arrows, symbol piles, and obvious teaching narration", () => {
    const rejected = [
      "Read more at https://example.com today.",
      "Change went -> gone in this sentence.",
      "Use this *** grammar pattern.",
      "Correction: I went to the store.",
      "更自然的说法：I went to the store.",
    ];
    for (const text of rejected) {
      expect(
        filterPlaybackSentences(text, {
          ...english,
          purpose: "listening",
        }),
      ).toEqual([]);
    }
  });

  it("rejects an obvious different-script or mixed-language line", () => {
    expect(
      filterPlaybackSentences("我不知道这个句子应该怎么表达。", {
        ...english,
        purpose: "listening",
      }),
    ).toEqual([]);
    expect(
      filterPlaybackSentences("I enjoyed it 但是后面的部分我完全听不懂。", {
        ...english,
        purpose: "listening",
      }),
    ).toEqual([]);
  });

  it("rejects strong native-language evidence for same-Latin-script pairs", () => {
    expect(
      filterPlaybackSentences("The weather is beautiful today.", {
        targetLanguage: "Spanish",
        nativeLanguage: "English",
        purpose: "listening",
      }),
    ).toEqual([]);
    expect(
      filterPlaybackSentences("Nos vemos mañana por la mañana.", {
        targetLanguage: "Spanish",
        nativeLanguage: "English",
        purpose: "listening",
      }).map((item) => item.text),
    ).toEqual(["Nos vemos mañana por la mañana."]);
  });

  it("rejects strong native-language evidence for Russian and Ukrainian", () => {
    expect(
      filterPlaybackSentences("Це дуже корисне пояснення для вас.", {
        targetLanguage: "Russian",
        nativeLanguage: "Ukrainian",
        purpose: "listening",
      }),
    ).toEqual([]);
    expect(
      filterPlaybackSentences("Это очень полезное объяснение для вас.", {
        targetLanguage: "Russian",
        nativeLanguage: "Ukrainian",
        purpose: "listening",
      }).map((item) => item.text),
    ).toEqual(["Это очень полезное объяснение для вас."]);
    expect(
      filterPlaybackSentences("Это очень полезное объяснение для вас.", {
        targetLanguage: "Ukrainian",
        nativeLanguage: "Russian",
        purpose: "listening",
      }),
    ).toEqual([]);
  });

  it("distinguishes Japanese kana from a shared-Han Chinese sentence", () => {
    expect(
      filterPlaybackSentences("我们明天一起去学校。", {
        targetLanguage: "Japanese",
        nativeLanguage: "Chinese",
        purpose: "listening",
      }),
    ).toEqual([]);
    expect(
      filterPlaybackSentences("明日は学校へ行きます。", {
        targetLanguage: "Japanese",
        nativeLanguage: "Chinese",
        purpose: "listening",
      }).map((item) => item.text),
    ).toEqual(["明日は学校へ行きます。"]);
    expect(
      filterPlaybackSentences("明日は学校へ行きます。", {
        targetLanguage: "Chinese",
        nativeLanguage: "Japanese",
        purpose: "listening",
      }),
    ).toEqual([]);
  });

  it("removes a short teaching label before merging conversational fragments", () => {
    expect(
      filterPlaybackSentences("Note. I can meet you tomorrow.", {
        ...english,
        purpose: "listening",
      }).map((item) => item.text),
    ).toEqual(["I can meet you tomorrow."]);
    expect(
      filterPlaybackSentences("Yes. I can meet you tomorrow.", {
        ...english,
        purpose: "listening",
      }).map((item) => item.text),
    ).toEqual(["Yes. I can meet you tomorrow."]);
  });

  it("uses the same multilingual teaching labels for standalone and prefixed forms", () => {
    expect(
      filterPlaybackSentences("Corrección. Nos vemos mañana por la mañana.", {
        targetLanguage: "Spanish",
        nativeLanguage: "English",
        purpose: "listening",
      }).map((item) => item.text),
    ).toEqual(["Nos vemos mañana por la mañana."]);
    expect(
      filterPlaybackSentences("Explication. Nous pouvons partir demain.", {
        targetLanguage: "French",
        nativeLanguage: "English",
        purpose: "listening",
      }).map((item) => item.text),
    ).toEqual(["Nous pouvons partir demain."]);
    expect(
      filterPlaybackSentences("Corrección: Debes usar el pasado.", {
        targetLanguage: "Spanish",
        nativeLanguage: "English",
        purpose: "listening",
      }),
    ).toEqual([]);
  });

  it("does not call a filtered remainder the whole source", () => {
    const queue = filterPlaybackSentences("Note. I can meet you tomorrow.", {
      ...english,
      purpose: "listening",
    });
    expect(queue).toHaveLength(1);
    expect(queue[0]?.isWholeSource).toBe(false);
  });

  it("hard-bounds every dictation chunk to 24 words without losing words", () => {
    const text = Array.from({ length: 53 }, (_, i) => `word${i + 1}`).join(" ");
    const chunks = filterPlaybackSentences(text, {
      ...english,
      purpose: "dictation",
    });
    expect(chunks).toHaveLength(3);
    expect(
      chunks.every(
        (chunk) =>
          playbackWordCount(chunk.text, "English") <= MAX_DICTATION_WORDS,
      ),
    ).toBe(true);
    expect(chunks.flatMap((chunk) => chunk.text.split(/\s+/))).toEqual(
      text.split(/\s+/),
    );
  });

  it("applies a stable content exclusion after segmentation", () => {
    const excluded = "We should meet there tomorrow.";
    const excludedKeys = new Set([playbackSentenceKey(excluded)]);
    expect(
      filterPlaybackSentences(
        `I can leave after lunch. ${excluded} Please bring your notes.`,
        { ...english, purpose: "listening", excludedKeys },
      ).map((item) => item.text),
    ).toEqual(["I can leave after lunch.", "Please bring your notes."]);
  });

  it("normalizes harmless typography into the same stable key", () => {
    expect(playbackSentenceKey("  IT’S   ready ,  now? ")).toBe(
      playbackSentenceKey("it's ready,now?"),
    );
  });

  it("retains punctuation that changes meaning or speech prosody in the key", () => {
    expect(playbackSentenceKey("Are you ready?")).not.toBe(
      playbackSentenceKey("Are you ready."),
    );
    expect(playbackSentenceKey("Let's eat, Grandma!")).not.toBe(
      playbackSentenceKey("Let's eat Grandma!"),
    );
  });
});
