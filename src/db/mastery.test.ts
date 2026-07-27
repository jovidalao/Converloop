import { describe, expect, it } from "vitest";
import { deriveReplayListeningSignals } from "./mastery";

const tracked = (...words: string[]) =>
  words.map((w) => ({ key: `listening:${w}`, label: w }));

describe("deriveReplayListeningSignals (replay-review listening bookkeeping)", () => {
  it("marks a tracked word missed this attempt as an error", () => {
    const signals = deriveReplayListeningSignals(
      "Where is the receipt?",
      ["receipt?"],
      tracked("receipt"),
    );
    expect(signals).toEqual([
      {
        key: "listening:receipt",
        label: "receipt",
        type: "vocab",
        kind: "error",
        example: "Where is the receipt?",
      },
    ]);
  });

  it("does not award correct evidence to other words on a partially wrong attempt", () => {
    const signals = deriveReplayListeningSignals(
      "The receipt is in this aisle",
      ["receipt"],
      tracked("receipt", "aisle"),
    );
    expect(signals.map((s) => [s.key, s.kind])).toEqual([
      ["listening:receipt", "error"],
    ]);
  });

  it("does not award correct evidence when the attempt failed without a missed expected token", () => {
    const signals = deriveReplayListeningSignals(
      "The receipt is here",
      [],
      tracked("receipt"),
      undefined,
      false,
    );
    expect(signals).toEqual([]);
  });

  it("marks a tracked word heard correctly (in the sentence, not missed) as correct", () => {
    const signals = deriveReplayListeningSignals(
      "Where is the receipt?",
      [], // nothing missed
      tracked("receipt"),
    );
    expect(signals.map((s) => [s.key, s.kind])).toEqual([
      ["listening:receipt", "correct"],
    ]);
  });

  it("never creates listening evidence for an untracked missed word", () => {
    // "passport" was missed but is not tracked — replay must not originate a new listening item.
    const signals = deriveReplayListeningSignals(
      "I lost my passport",
      ["passport"],
      tracked("receipt"), // only receipt is tracked, and it isn't in this sentence
    );
    expect(signals).toEqual([]);
  });

  it("ignores tracked words that don't appear in the spoken sentence", () => {
    const signals = deriveReplayListeningSignals(
      "Where is the receipt?",
      ["receipt?"],
      tracked("receipt", "aisle"), // aisle is tracked but not in the sentence
    );
    expect(signals.map((s) => s.key)).toEqual(["listening:receipt"]);
  });

  it("matches words regardless of surrounding punctuation/case", () => {
    const signals = deriveReplayListeningSignals(
      "Receipt, please.",
      ["Receipt,"],
      tracked("receipt"),
    );
    expect(signals).toEqual([
      {
        key: "listening:receipt",
        label: "receipt",
        type: "vocab",
        kind: "error",
        example: "Receipt, please.",
      },
    ]);
  });

  it("returns nothing when no listening words are tracked yet", () => {
    expect(
      deriveReplayListeningSignals("Where is the receipt?", ["receipt?"], []),
    ).toEqual([]);
  });
});
