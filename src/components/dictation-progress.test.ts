import { describe, expect, it } from "vitest";
import {
  createEmptyDictationProgress,
  DICTATION_MASTERY_THRESHOLD,
  dictationMasteryKey,
  findNextUnmasteredItem,
  getDictationCursor,
  isDictationMastered,
  parseDictationProgress,
  recordDictationAttempt,
  resetDictationMastery,
  selectionKey,
  setDictationCursor,
} from "./dictation-progress";

// Record `count` correct attempts in a row — enough to master at the default threshold.
function master(
  progress: ReturnType<typeof createEmptyDictationProgress>,
  key: string,
  mode: "audio" | "meaning",
  count = DICTATION_MASTERY_THRESHOLD,
) {
  let next = progress;
  for (let i = 0; i < count; i++) {
    next = recordDictationAttempt(next, key, mode, true);
  }
  return next;
}

describe("dictation progress", () => {
  it("tracks correct and incorrect attempts separately for each prompt mode", () => {
    let progress = createEmptyDictationProgress();

    progress = recordDictationAttempt(
      progress,
      "hello there",
      "audio",
      false,
      100,
    );
    progress = recordDictationAttempt(
      progress,
      "hello there",
      "audio",
      true,
      200,
    );

    expect(progress.attempts["hello there"]?.audio).toEqual({
      correctCount: 1,
      incorrectCount: 1,
      consecutiveCorrect: 1,
      updatedAt: 200,
    });
    // One correct is not mastery — the threshold is more than one.
    expect(isDictationMastered(progress, "hello there", "audio")).toBe(false);
    expect(isDictationMastered(progress, "hello there", "meaning")).toBe(false);
  });

  it("masters a line only after the threshold of correct attempts", () => {
    let progress = createEmptyDictationProgress();
    for (let i = 1; i <= DICTATION_MASTERY_THRESHOLD; i++) {
      progress = recordDictationAttempt(progress, "ship it", "audio", true);
      expect(isDictationMastered(progress, "ship it", "audio")).toBe(
        i >= DICTATION_MASTERY_THRESHOLD,
      );
    }
  });

  it("makes a later mistake re-prove a mastered line from scratch", () => {
    let progress = master(createEmptyDictationProgress(), "ship it", "audio");
    expect(isDictationMastered(progress, "ship it", "audio")).toBe(true);

    // A mistake breaks the streak, dropping the line back into rotation.
    progress = recordDictationAttempt(progress, "ship it", "audio", false);
    expect(isDictationMastered(progress, "ship it", "audio")).toBe(false);

    // One correct after the slip is NOT enough: the streak restarts at zero, so the line must be answered
    // correctly the full threshold of times in a row before it retires again (no one-lucky-redo recovery).
    progress = recordDictationAttempt(progress, "ship it", "audio", true);
    expect(isDictationMastered(progress, "ship it", "audio")).toBe(false);

    progress = recordDictationAttempt(progress, "ship it", "audio", true);
    expect(isDictationMastered(progress, "ship it", "audio")).toBe(true);
  });

  it("keeps homophone apostrophes distinct so different sentences don't share progress", () => {
    // Pre-v3 these collapsed (all apostrophes were stripped), so "it's"/"its" shared one record.
    expect(dictationMasteryKey("It's time.")).not.toBe(
      dictationMasteryKey("Its time"),
    );
    // Curly and straight apostrophes still fold together; edge punctuation is still dropped.
    expect(dictationMasteryKey("don’t!")).toBe(dictationMasteryKey("'don't'"));
  });

  it("keys mastery by sentence content, not message instance", () => {
    const key = dictationMasteryKey("Let's ship it today.");
    expect(key).toBe(dictationMasteryKey("let's  ship   it today"));

    const progress = master(createEmptyDictationProgress(), key, "audio");
    // Two different turns carrying the same sentence share the key, so both are mastered at once.
    const items = [
      { id: "turn-1:ai", masteryKey: key },
      { id: "turn-9:ai", masteryKey: key },
      { id: "turn-2:ai", masteryKey: dictationMasteryKey("Something else") },
    ];
    expect(findNextUnmasteredItem(items, null, progress, "audio", 1)?.id).toBe(
      "turn-2:ai",
    );
  });

  it("restores a separate cursor for each selection and prompt mode", () => {
    const key = selectionKey(["conversation-b", "conversation-a"]);
    let progress = createEmptyDictationProgress();

    progress = setDictationCursor(progress, key, "audio", "turn-2:user");
    progress = setDictationCursor(progress, key, "meaning", "turn-4:ai");

    expect(selectionKey(["conversation-a", "conversation-b"])).toBe(key);
    expect(getDictationCursor(progress, key, "audio")).toBe("turn-2:user");
    expect(getDictationCursor(progress, key, "meaning")).toBe("turn-4:ai");
    expect(
      getDictationCursor(progress, selectionKey(["conversation-a"]), "audio"),
    ).toBeNull();
  });

  it("falls back safely when persisted data is missing or malformed", () => {
    expect(parseDictationProgress(null)).toEqual(
      createEmptyDictationProgress(),
    );
    expect(parseDictationProgress("{bad json")).toEqual(
      createEmptyDictationProgress(),
    );
    expect(
      parseDictationProgress(
        JSON.stringify({
          version: 1,
          attempts: {
            "hello there": {
              audio: {
                correctCount: 2,
                incorrectCount: 3,
                consecutiveCorrect: 0,
                updatedAt: 123,
              },
            },
          },
          cursors: { selection: { audio: "turn-1:ai" } },
        }),
      ),
    ).toEqual({
      version: 1,
      attempts: {
        "hello there": {
          audio: {
            correctCount: 2,
            incorrectCount: 3,
            consecutiveCorrect: 0,
            updatedAt: 123,
          },
        },
      },
      cursors: { selection: { audio: "turn-1:ai" } },
    });
  });

  it("skips mastered items when moving through the source order", () => {
    const items = [{ id: "one" }, { id: "two" }, { id: "three" }];
    const progress = master(createEmptyDictationProgress(), "two", "audio");

    expect(findNextUnmasteredItem(items, "one", progress, "audio", 1)?.id).toBe(
      "three",
    );
    expect(
      findNextUnmasteredItem(items, "three", progress, "audio", 1)?.id,
    ).toBe("one");
    expect(
      findNextUnmasteredItem(items, "one", progress, "meaning", 1)?.id,
    ).toBe("two");
  });

  it("returns null once every line in the queue is mastered", () => {
    const items = [{ id: "one" }, { id: "two" }];
    let progress = createEmptyDictationProgress();
    progress = master(progress, "one", "audio");
    progress = master(progress, "two", "audio");

    expect(
      findNextUnmasteredItem(items, "one", progress, "audio", 1),
    ).toBeNull();
    expect(
      findNextUnmasteredItem(items, null, progress, "audio", 1),
    ).toBeNull();
  });

  it("walks backward through the source order, skipping mastered lines", () => {
    const items = [{ id: "one" }, { id: "two" }, { id: "three" }];
    const progress = master(createEmptyDictationProgress(), "two", "audio");

    expect(
      findNextUnmasteredItem(items, "three", progress, "audio", -1)?.id,
    ).toBe("one");
    expect(
      findNextUnmasteredItem(items, "one", progress, "audio", -1)?.id,
    ).toBe("three");
  });

  it("loops back to the same line when it is the last one unmastered", () => {
    const items = [{ id: "one" }, { id: "two" }, { id: "three" }];
    let progress = createEmptyDictationProgress();
    progress = master(progress, "one", "audio");
    progress = master(progress, "three", "audio");

    expect(findNextUnmasteredItem(items, "two", progress, "audio", 1)?.id).toBe(
      "two",
    );
    expect(
      findNextUnmasteredItem(items, "two", progress, "audio", -1)?.id,
    ).toBe("two");
  });

  it("resumes from the correct end when the current line left the queue", () => {
    const items = [{ id: "one" }, { id: "two" }, { id: "three" }];
    const progress = master(createEmptyDictationProgress(), "one", "audio");

    // The cursor pointed at a now-filtered-out line: forward resumes from the
    // head, backward from the tail (both skipping mastered "one").
    expect(
      findNextUnmasteredItem(items, "removed", progress, "audio", 1)?.id,
    ).toBe("two");
    expect(
      findNextUnmasteredItem(items, "removed", progress, "audio", -1)?.id,
    ).toBe("three");
  });

  it("resets mastery for one mode without disturbing the other", () => {
    let progress = createEmptyDictationProgress();
    progress = master(progress, "one", "audio");
    progress = master(progress, "two", "audio");
    progress = master(progress, "one", "meaning");

    progress = resetDictationMastery(progress, ["one", "two"], "audio");
    expect(isDictationMastered(progress, "one", "audio")).toBe(false);
    expect(isDictationMastered(progress, "two", "audio")).toBe(false);
    // The other mode's mastery survives.
    expect(isDictationMastered(progress, "one", "meaning")).toBe(true);
  });

  it("clears one prompt mode's cursor without disturbing the other", () => {
    const key = selectionKey(["conversation-a"]);
    let progress = createEmptyDictationProgress();
    progress = setDictationCursor(progress, key, "audio", "turn-1:ai");
    progress = setDictationCursor(progress, key, "meaning", "turn-2:ai");

    progress = setDictationCursor(progress, key, "audio", null);
    expect(getDictationCursor(progress, key, "audio")).toBeNull();
    expect(getDictationCursor(progress, key, "meaning")).toBe("turn-2:ai");

    progress = setDictationCursor(progress, key, "meaning", null);
    expect(getDictationCursor(progress, key, "meaning")).toBeNull();
    expect(progress.cursors[key]).toBeUndefined();
  });
});
