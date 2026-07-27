import { describe, expect, it } from "vitest";
import type { ListeningItem } from "../tts/listening";
import { playbackSentenceKey } from "../tts/playback-sentence-filter";
import {
  buildDictationQueueItems,
  segmentDictationSentences,
  toDictationPlainText,
} from "./dictation-text";

describe("toDictationPlainText", () => {
  it("removes emphasis markers from a conversation reply", () => {
    expect(
      toDictationPlainText(
        "Which do you **prefer to do**? Try *closing* ~~late~~.",
      ),
    ).toBe("Which do you prefer to do? Try closing late.");
  });

  it("keeps readable content from common Markdown structures", () => {
    expect(
      toDictationPlainText(
        "## Try this\n- Read [the guide](https://example.com) with `focus`.\n- Then answer.",
      ),
    ).toBe("Try this Read the guide with focus. Then answer.");
  });

  it("removes code fences but keeps their contents", () => {
    expect(toDictationPlainText("```text\nSpeak clearly.\n```")).toBe(
      "Speak clearly.",
    );
  });
});

describe("segmentDictationSentences", () => {
  it("splits a multi-sentence reply into one item per sentence", () => {
    expect(
      segmentDictationSentences(
        "I went to the market. Then I cooked dinner. It was great!",
      ),
    ).toEqual([
      "I went to the market.",
      "Then I cooked dinner.",
      "It was great!",
    ]);
  });

  it("folds a leading filler fragment into the next sentence", () => {
    expect(segmentDictationSentences("Yes. I can do that today.")).toEqual([
      "Yes. I can do that today.",
    ]);
  });

  it("merges a tiny fragment back so a real sentence is not lost", () => {
    expect(segmentDictationSentences("Mr. Smith went home early.")).toEqual([
      "Mr. Smith went home early.",
    ]);
  });

  it("returns a single item for a line with no sentence punctuation", () => {
    expect(segmentDictationSentences("just a phrase here")).toEqual([
      "just a phrase here",
    ]);
  });

  it("drops an ultra-short line entirely", () => {
    expect(segmentDictationSentences("Sure!")).toEqual([]);
  });

  it("breaks an over-long sentence on clause punctuation", () => {
    const long =
      "I went to the market this morning, then I cooked a big lunch for everyone, and finally I cleaned the whole kitchen before dark.";
    const out = segmentDictationSentences(long);
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((s) => s.split(/\s+/).filter(Boolean).length <= 12)).toBe(
      true,
    );
    // No words are lost — joined pieces equal the original word sequence.
    expect(out.join(" ")).toBe(long);
  });

  it("leaves a long sentence whole when it has no clause punctuation to break on", () => {
    const runOn =
      "the quick brown fox jumped over the lazy sleeping dog again and again all day";
    expect(segmentDictationSentences(runOn)).toEqual([runOn]);
  });

  it("does not split a short sentence that has commas", () => {
    expect(segmentDictationSentences("Yes, of course.")).toEqual([
      "Yes, of course.",
    ]);
  });

  it("never drops a short tail when hard-splitting above the 24-word cap", () => {
    const runOn = Array.from({ length: 25 }, (_, i) => `word${i + 1}`).join(
      " ",
    );
    const out = segmentDictationSentences(runOn);
    expect(out.length).toBe(2);
    expect(out.join(" ")).toBe(runOn);
    expect(out.every((part) => part.split(/\s+/).length <= 24)).toBe(true);
  });
});

describe("buildDictationQueueItems", () => {
  const source: ListeningItem[] = [
    {
      id: "turn:ai",
      conversationId: "conversation",
      turnId: "turn",
      side: "ai",
      text: "We can meet after lunch. Please bring your notes tomorrow.",
      nativePrompt: "source-level translation",
    },
  ];

  it("builds preview/practice from the same filtered queue and drops split prompts", () => {
    const queue = buildDictationQueueItems(source, {
      targetLanguage: "English",
      nativeLanguage: "Chinese",
    });
    expect(queue.map((item) => item.text)).toEqual([
      "We can meet after lunch.",
      "Please bring your notes tomorrow.",
    ]);
    expect(queue.every((item) => item.masteryKey.length > 0)).toBe(true);
    expect(queue.every((item) => item.nativePrompt === undefined)).toBe(true);
  });

  it("honors the same shared exclusion as Listening", () => {
    const excluded = "Please bring your notes tomorrow.";
    const queue = buildDictationQueueItems(source, {
      targetLanguage: "English",
      nativeLanguage: "Chinese",
      excludedKeys: new Set([playbackSentenceKey(excluded)]),
    });
    expect(queue.map((item) => item.text)).toEqual([
      "We can meet after lunch.",
    ]);
  });
});
