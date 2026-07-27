import { describe, expect, it } from "vitest";
import { playbackSentenceKey } from "./playback-sentence-filter";
import {
  clearPlaybackSentenceExclusions,
  excludePlaybackSentence,
  loadSentenceExclusionKeys,
  parseSentenceExclusionKeys,
  serializeSentenceExclusionKeys,
} from "./sentence-exclusions";

class MemoryStorage {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe("shared sentence exclusions", () => {
  it("persists only a stable content key, never the original sentence", () => {
    const storage = new MemoryStorage();
    const sentence = "Please bring your passport tomorrow.";
    const keys = excludePlaybackSentence(sentence, storage);
    expect(keys).toEqual(new Set([playbackSentenceKey(sentence)]));
    const raw = [...storage.values.values()][0] ?? "";
    expect(raw).not.toContain("passport");
    expect(loadSentenceExclusionKeys(storage)).toEqual(keys);
  });

  it("deduplicates the same normalized sentence across both consumers", () => {
    const storage = new MemoryStorage();
    excludePlaybackSentence("It's ready now.", storage);
    excludePlaybackSentence("  IT’S   ready now. ", storage);
    expect(loadSentenceExclusionKeys(storage).size).toBe(1);
  });

  it("fails closed on malformed storage and ignores non-key data", () => {
    expect(parseSentenceExclusionKeys("not-json")).toEqual(new Set());
    expect(
      parseSentenceExclusionKeys(
        JSON.stringify({
          version: 1,
          keys: ["raw sentence", playbackSentenceKey("A real sentence here")],
        }),
      ),
    ).toEqual(new Set([playbackSentenceKey("A real sentence here")]));
  });

  it("serializes deterministically and supports restoring all sentences", () => {
    const storage = new MemoryStorage();
    const keys = new Set([
      playbackSentenceKey("Second sentence here."),
      playbackSentenceKey("First sentence here."),
    ]);
    expect(
      parseSentenceExclusionKeys(serializeSentenceExclusionKeys(keys)),
    ).toEqual(keys);
    excludePlaybackSentence("First sentence here.", storage);
    expect(clearPlaybackSentenceExclusions(storage)).toEqual(new Set());
    expect(loadSentenceExclusionKeys(storage)).toEqual(new Set());
  });
});
