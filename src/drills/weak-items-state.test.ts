import { describe, expect, it } from "vitest";
import type { TutorAnalysis } from "../agents/schema";
import type { ReviewDrillItem } from "./types";
import {
  analysisForPinnedWeakItem,
  applyWeakItemsAttempt,
  currentWeakItem,
  gradePinnedWeakItem,
  initialWeakItemsState,
  inspectWeakItemsStoredTurns,
  parseWeakItemsAttemptMetadata,
  reconstructWeakItemsState,
  reconstructWeakItemsStateFromStoredTurns,
  settleWeakItemsBookkeeping,
  WEAK_ITEMS_ATTEMPT_METADATA_KEY,
  weakItemsAttemptMetadata,
  weakItemsSessionBlockReason,
} from "./weak-items-state";

const items: ReviewDrillItem[] = [
  {
    key: "grammar:article_usage",
    label: "article usage",
    type: "grammar",
    example: null,
    notes: null,
    assistance: "none",
  },
  {
    key: "collocation:make_a_decision",
    label: "make a decision",
    type: "collocation",
    example: null,
    notes: null,
    assistance: "none",
  },
];

function analysis(opts: {
  correctKey?: string;
  errorKey?: string;
}): TutorAnalysis {
  return {
    is_correct: !opts.errorKey,
    corrected: "answer",
    natural: "answer",
    issues: opts.errorKey
      ? [
          {
            category: "grammar",
            span_original: "x",
            span_corrected: "y",
            explanation: "why",
            severity: "moderate",
            mastery_key: opts.errorKey,
            mastery_label: "item",
            mastery_type: "grammar",
          },
        ]
      : [],
    mastery_updates: opts.correctKey
      ? [
          {
            key: opts.correctKey,
            label: "item",
            type: "grammar",
            signal: "correct",
          },
        ]
      : [],
    highlight: null,
    expression_gap: null,
  };
}

function applyAnalysis(
  state: ReturnType<typeof initialWeakItemsState>,
  value: TutorAnalysis,
  id: string,
  sourceItems = items,
) {
  const target = currentWeakItem(sourceItems, state);
  if (!target) throw new Error("expected active target");
  return applyWeakItemsAttempt(state, gradePinnedWeakItem(value, target, id));
}

describe("weak-items code-owned state", () => {
  it("passes only after two consecutive independently-correct retrievals", () => {
    let state = initialWeakItemsState(items);
    state = applyAnalysis(state, analysis({ correctKey: items[0].key }), "t1");
    expect(state.currentIndex).toBe(0);
    expect(state.items[0].consecutiveIndependentCorrect).toBe(1);

    state = applyAnalysis(state, analysis({ correctKey: items[0].key }), "t2");
    expect(state.items[0].status).toBe("passed");
    expect(state.currentIndex).toBe(1);
  });

  it("resets the consecutive success count on error or partial", () => {
    let state = initialWeakItemsState(items);
    state = applyAnalysis(state, analysis({ correctKey: items[0].key }), "t1");
    state = applyAnalysis(state, analysis({ errorKey: items[0].key }), "t2");
    expect(state.items[0].consecutiveIndependentCorrect).toBe(0);

    state = initialWeakItemsState(items);
    state = applyAnalysis(state, analysis({ correctKey: items[0].key }), "t3");
    state = applyAnalysis(state, analysis({}), "t4");
    expect(state.items[0].consecutiveIndependentCorrect).toBe(0);
  });

  it("advances after three attempts even without passing", () => {
    let state = initialWeakItemsState(items);
    state = applyAnalysis(state, analysis({}), "t1");
    state = applyAnalysis(state, analysis({}), "t2");
    state = applyAnalysis(state, analysis({}), "t3");
    expect(state.items[0]).toMatchObject({
      attempts: 3,
      status: "attempt_limit",
    });
    expect(state.currentIndex).toBe(1);
  });

  it("does not count a model-assisted correct as independent", () => {
    const assistedItems = [{ ...items[0], assistance: "model" as const }];
    let state = initialWeakItemsState(assistedItems);
    state = applyAnalysis(
      state,
      analysis({ correctKey: assistedItems[0].key }),
      "t1",
      assistedItems,
    );
    expect(state.items[0]).toMatchObject({
      attempts: 1,
      consecutiveIndependentCorrect: 0,
      status: "active",
    });
    expect(state.previousAttempt?.outcome).toBe("assisted_correct");
  });

  it("uses the strongest assistance actually shown during the attempt", () => {
    const target = { ...items[0], assistance: "none" as const };
    const attempt = gradePinnedWeakItem(
      analysis({ correctKey: target.key }),
      target,
      "revealed-model",
      "model",
    );

    expect(attempt.assistance).toBe("model");
    expect(attempt.outcome).toBe("assisted_correct");
    const state = applyWeakItemsAttempt(
      initialWeakItemsState([target]),
      attempt,
    );
    expect(state.items[0].consecutiveIndependentCorrect).toBe(0);
  });

  it("rejects a correct signal for a key other than the pinned key", () => {
    let state = initialWeakItemsState(items);
    const wrong = analysis({ correctKey: items[1].key });
    state = applyAnalysis(state, wrong, "t1");
    expect(state.previousAttempt?.outcome).toBe("key_mismatch");
    expect(state.items[0].consecutiveIndependentCorrect).toBe(0);
    expect(analysisForPinnedWeakItem(wrong, items[0]).mastery_updates).toEqual([
      expect.objectContaining({
        key: items[0].key,
        signal: "introduced",
      }),
    ]);
  });

  it("lets a pinned error win over a contradictory pinned correct in the ledger", () => {
    const contradictory = analysis({
      correctKey: items[0].key,
      errorKey: items[0].key,
    });
    const filtered = analysisForPinnedWeakItem(contradictory, items[0]);
    expect(filtered.issues).toHaveLength(1);
    expect(filtered.mastery_updates).toEqual([]);
  });

  it("reconstructs on reload and ignores the same stable turn id on retry", () => {
    const first = gradePinnedWeakItem(
      analysis({ correctKey: items[0].key }),
      items[0],
      "stable-turn",
    );
    const reloaded = reconstructWeakItemsState(items, [first]);
    const retried = applyWeakItemsAttempt(reloaded, first);
    expect(retried).toEqual(reloaded);
    expect(retried.items[0]).toMatchObject({
      attempts: 1,
      consecutiveIndependentCorrect: 1,
    });
  });

  it("reloads versioned attempt metadata without reinterpreting tutor output", () => {
    const storedAttempts = [
      gradePinnedWeakItem(
        analysis({ correctKey: items[0].key }),
        items[0],
        "item-0-first",
      ),
      gradePinnedWeakItem(
        analysis({ correctKey: items[0].key }),
        items[0],
        "item-0-second",
      ),
      gradePinnedWeakItem(
        analysis({ correctKey: items[1].key }),
        items[1],
        "item-1-first",
      ),
    ];
    const parsed = storedAttempts.map((attempt) =>
      parseWeakItemsAttemptMetadata(
        JSON.stringify({
          ...analysis({ correctKey: "future:policy_may_change" }),
          [WEAK_ITEMS_ATTEMPT_METADATA_KEY]: weakItemsAttemptMetadata(
            attempt,
            undefined,
            "applied",
          ),
        }),
        attempt.turnId,
      ),
    );
    expect(parsed.every((attempt) => attempt !== null)).toBe(true);
    const reloaded = reconstructWeakItemsState(
      items,
      parsed.filter((attempt) => attempt !== null),
    );

    expect(reloaded.items[0]).toMatchObject({ attempts: 2, status: "passed" });
    expect(reloaded.items[1]).toMatchObject({
      attempts: 1,
      consecutiveIndependentCorrect: 1,
      status: "active",
    });
    expect(reloaded.previousAttempt?.targetKey).toBe(items[1].key);
  });

  it("does not count legacy analysis JSON without attempt metadata", () => {
    expect(
      parseWeakItemsAttemptMetadata(
        JSON.stringify(analysis({ correctKey: items[0].key })),
        "legacy-turn",
      ),
    ).toBeNull();
    expect(reconstructWeakItemsState(items, [])).toEqual(
      initialWeakItemsState(items),
    );
  });

  it("reconstructs only marked, authored, on-record, non-copied turns", () => {
    const attempt = gradePinnedWeakItem(
      analysis({ correctKey: items[0].key }),
      items[0],
      "eligible",
    );
    const marked = JSON.stringify({
      ...analysis({ correctKey: items[0].key }),
      [WEAK_ITEMS_ATTEMPT_METADATA_KEY]: weakItemsAttemptMetadata(
        attempt,
        undefined,
        "applied",
      ),
    });
    const base = {
      analysisJson: marked,
      origin: "user_authored",
      userInput: "answer",
      excludeFromContext: false,
      copiedFromTurnId: null,
    };
    const state = reconstructWeakItemsStateFromStoredTurns(items, [
      { ...base, id: "legacy", analysisJson: JSON.stringify(analysis({})) },
      { ...base, id: "prompt", origin: "prompt_command" },
      { ...base, id: "off-record", excludeFromContext: true },
      { ...base, id: "copied", copiedFromTurnId: "source" },
      { ...base, id: "eligible" },
    ]);

    expect(state.processedTurnIds).toEqual(["eligible"]);
    expect(state.items[0]).toMatchObject({
      attempts: 1,
      consecutiveIndependentCorrect: 1,
    });
  });

  it("keeps pending metadata out of progress until bookkeeping is applied", () => {
    const attempt = gradePinnedWeakItem(
      analysis({ correctKey: items[0].key }),
      items[0],
      "pending",
    );
    const stored = (bookkeeping: "pending" | "applied") => ({
      id: attempt.turnId,
      analysisJson: JSON.stringify({
        ...analysis({ correctKey: items[0].key }),
        [WEAK_ITEMS_ATTEMPT_METADATA_KEY]: weakItemsAttemptMetadata(
          attempt,
          undefined,
          bookkeeping,
        ),
      }),
      origin: "user_authored",
      userInput: "answer",
      excludeFromContext: false,
      copiedFromTurnId: null,
    });

    const pending = inspectWeakItemsStoredTurns(items, [stored("pending")]);
    expect(pending.state.items[0].attempts).toBe(0);
    expect(pending.pending).toHaveLength(1);
    const applied = inspectWeakItemsStoredTurns(items, [stored("applied")]);
    expect(applied.state.items[0].attempts).toBe(1);
    expect(applied.pending).toEqual([]);
  });

  it("fails readiness closed for missing/mismatched language or disabled Tutor", () => {
    expect(weakItemsSessionBlockReason(null, "en", true)).toBe("restart");
    expect(weakItemsSessionBlockReason("es", "en", true)).toBe("restart");
    expect(weakItemsSessionBlockReason("en", "en", false)).toBe(
      "tutor_disabled",
    );
    expect(weakItemsSessionBlockReason("en", "en", true)).toBeNull();
  });

  it("recovers fault-injected bookkeeping without duplicate evidence", async () => {
    let evidenceCount = 0;
    let eventExists = false;
    let failMarkApplied = true;
    const recordOnce = async () => {
      if (!eventExists) {
        eventExists = true;
        evidenceCount += 1;
      }
    };
    const markApplied = async () => {
      if (failMarkApplied) throw new Error("injected metadata failure");
    };

    await expect(
      settleWeakItemsBookkeeping(recordOnce, markApplied),
    ).rejects.toThrow("injected metadata failure");
    failMarkApplied = false;
    await settleWeakItemsBookkeeping(recordOnce, markApplied);
    expect(evidenceCount).toBe(1);
  });

  it("projects a pinned expression-gap key item as matching error evidence", () => {
    const gapAnalysis: TutorAnalysis = {
      ...analysis({}),
      is_correct: false,
      expression_gap: {
        mastery_key: "gap:ask_for_help",
        mastery_label: "ask for help",
        original: "帮我一下",
        target_expression: "Could you help me?",
        explanation: "Use could you",
        key_items: [
          {
            text: "could you",
            gloss: "可以请你",
            mastery_key: items[0].key,
            mastery_label: items[0].label,
            mastery_type: "grammar",
          },
        ],
      },
    };
    expect(gradePinnedWeakItem(gapAnalysis, items[0], "gap").outcome).toBe(
      "error",
    );
    const projected = analysisForPinnedWeakItem(gapAnalysis, items[0]);
    expect(projected.expression_gap).toBeNull();
    expect(projected.issues).toHaveLength(1);
    expect(projected.issues[0]?.mastery_key).toBe(items[0].key);
  });

  it("completes after the final item passes or reaches its attempt limit", () => {
    let state = initialWeakItemsState([items[0]]);
    state = applyAnalysis(state, analysis({ correctKey: items[0].key }), "t1", [
      items[0],
    ]);
    state = applyAnalysis(state, analysis({ correctKey: items[0].key }), "t2", [
      items[0],
    ]);
    expect(state.status).toBe("complete");
    expect(state.currentIndex).toBeNull();
  });
});
