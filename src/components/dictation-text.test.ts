import { describe, expect, it } from "vitest";
import {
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
});
