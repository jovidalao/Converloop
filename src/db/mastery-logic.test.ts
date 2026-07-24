import { describe, expect, it } from "vitest";
import type { TutorAnalysis } from "../agents/schema";
import {
  applyEvidenceSignal,
  applySignal,
  deriveSignals,
  dueReviewScore,
  effectiveMasteryStatus,
  foldMasteryAccounting,
  foldRetentionModel,
  type MasteryCounters,
  type MasteryEventLike,
  minSeenForKnown,
  normalizeKey,
  rankReviewDue,
  retentionScore,
  retentionStrengthDays,
  type SignalKind,
  signalCountsAsRetrieval,
  TEMPORARY_TUTOR_KEY_PREFIX,
} from "./mastery-logic";

describe("effectiveMasteryStatus", () => {
  it("uses an explicit learner override without changing computed evidence", () => {
    const computed = "struggling" as const;
    expect(effectiveMasteryStatus(computed, "known")).toBe("known");
    expect(effectiveMasteryStatus(computed, null)).toBe("struggling");
    expect(computed).toBe("struggling");
  });
});

describe("normalizeKey", () => {
  it("case and whitespace drift converges to the same key", () => {
    expect(normalizeKey("Grammar:Article_Usage")).toBe("grammar:article_usage");
    expect(normalizeKey("  grammar:article usage  ")).toBe(
      "grammar:article_usage",
    );
    expect(normalizeKey("collocation:make  vs  do")).toBe(
      "collocation:make_vs_do",
    );
  });

  it("no underscores left adjacent to the colon", () => {
    expect(normalizeKey("gap: decline request politely")).toBe(
      "gap:decline_request_politely",
    );
  });
});

describe("applySignal", () => {
  it("seen_count < 3 always yields learning", () => {
    const a = applySignal({ seenCount: 0, errorCount: 0 }, "error", 1);
    expect(a).toMatchObject({
      seenCount: 1,
      errorCount: 1,
      status: "learning",
    });
    const b = applySignal({ seenCount: 1, errorCount: 1 }, "error", 1);
    expect(b.status).toBe("learning");
  });

  it("high error rate → struggling", () => {
    // 3 consecutive errors: seen=3 err=3 errRate=1 > 0.4
    const c = { seenCount: 2, errorCount: 2 };
    const r = applySignal(c, "error", 1);
    expect(r).toMatchObject({
      seenCount: 3,
      errorCount: 3,
      status: "struggling",
    });
  });

  it("low error rate → known", () => {
    // seen=3 err=0 errRate=0 < 0.15
    const r = applySignal({ seenCount: 2, errorCount: 0 }, "correct", 1);
    expect(r).toMatchObject({ seenCount: 3, errorCount: 0, status: "known" });
  });

  it("correct does not increment error_count", () => {
    expect(
      applySignal({ seenCount: 5, errorCount: 2 }, "correct").errorCount,
    ).toBe(2);
  });

  it("introduced counts as an exposure only — does not increment seen_count/error_count and does not push to known", () => {
    const r = applySignal({ seenCount: 2, errorCount: 0 }, "introduced", 1);
    expect(r).toMatchObject({
      seenCount: 2,
      errorCount: 0,
      status: "learning",
      lastSeenAt: 1,
    });
  });

  it("gap increments error_count just like error", () => {
    expect(applySignal({ seenCount: 5, errorCount: 2 }, "gap").errorCount).toBe(
      3,
    );
  });
});

describe("evidence-aware accounting", () => {
  const context = (assistance: "none" | "sentence_starter" | "model") => ({
    modality: "writing" as const,
    assistance,
    elicitation: "review_task" as const,
    outcome: "correct" as const,
  });

  it("counts unaided correct production as retrieval", () => {
    expect(signalCountsAsRetrieval("correct", context("none"))).toBe(true);
    expect(
      applyEvidenceSignal(
        { seenCount: 2, errorCount: 0 },
        "correct",
        context("none"),
        1,
      ),
    ).toMatchObject({ seenCount: 3, status: "known" });
  });

  it("keeps model/sentence-starter success as audit evidence without promoting mastery", () => {
    for (const assistance of ["sentence_starter", "model"] as const) {
      expect(signalCountsAsRetrieval("correct", context(assistance))).toBe(
        false,
      );
      expect(
        applyEvidenceSignal(
          { seenCount: 2, errorCount: 0 },
          "correct",
          context(assistance),
          1,
        ),
      ).toMatchObject({ seenCount: 2, status: "learning" });
    }
  });

  it("still counts an assisted failed attempt as negative retrieval evidence", () => {
    expect(signalCountsAsRetrieval("error", context("model"))).toBe(true);
  });
});

describe("foldMasteryAccounting (event projector)", () => {
  const sig = (
    kind: SignalKind,
    createdAt: number,
    source: MasteryEventLike["source"] = "tutor",
  ): MasteryEventLike => ({ kind, createdAt, source, payloadJson: null });
  const manual = (
    action: string,
    createdAt: number,
    extra: Record<string, unknown> = {},
  ): MasteryEventLike => ({
    kind: "correct",
    createdAt,
    source: "manual",
    payloadJson: JSON.stringify({ manual_action: action, ...extra }),
  });

  it("replays a signal sequence identically to the incremental applySignal path", () => {
    const kinds: SignalKind[] = [
      "error",
      "correct",
      "correct",
      "introduced",
      "correct",
      "error",
      "correct",
    ];
    // The live path folds one event at a time through applySignal — the projector must match it exactly.
    let incremental: MasteryCounters = {
      seenCount: 0,
      errorCount: 0,
      status: "learning",
      lastSeenAt: 0,
    };
    kinds.forEach((k, i) => {
      incremental = applySignal(incremental, k, i + 1);
    });
    const events = kinds.map((k, i) => sig(k, i + 1));
    const { lastRetrievedAt, ...accounting } = foldMasteryAccounting(events);
    expect(accounting).toEqual(incremental);
    // Retrieval anchor = the last non-introduced signal (the closing "correct" at t=7).
    expect(lastRetrievedAt).toBe(7);
  });

  it("advances lastRetrievedAt only on active retrievals, not on exposure", () => {
    const events = [sig("correct", 1), sig("introduced", 5)];
    const r = foldMasteryAccounting(events);
    expect(r.lastSeenAt).toBe(5); // exposure still updates recency...
    expect(r.lastRetrievedAt).toBe(1); // ...but not the retrieval anchor
  });

  it("does not advance retrieval accounting for a model-assisted correct event", () => {
    const assisted = {
      ...sig("correct", 5),
      payloadJson: JSON.stringify({
        evidence_context: {
          modality: "writing",
          assistance: "model",
          elicitation: "review_task",
          outcome: "correct",
        },
      }),
    };
    expect(foldMasteryAccounting([assisted])).toEqual({
      seenCount: 0,
      errorCount: 0,
      status: "learning",
      lastSeenAt: 5,
      lastRetrievedAt: null,
    });
  });

  it("orders by createdAt regardless of input order", () => {
    const events = [sig("correct", 3), sig("error", 1), sig("correct", 2)];
    // sorted: error(1) → seen1/err1, correct(2) → seen2/err1, correct(3) → seen3/err1.
    expect(foldMasteryAccounting(events)).toMatchObject({
      seenCount: 3,
      errorCount: 1,
      lastSeenAt: 3,
    });
  });

  it("replays a mark_known event: bumps seen_count to the known floor for its errors", () => {
    const events = [sig("error", 1), sig("error", 2), manual("mark_known", 3)];
    expect(foldMasteryAccounting(events)).toEqual({
      seenCount: minSeenForKnown(2),
      errorCount: 2,
      status: "known",
      lastSeenAt: 3,
      lastRetrievedAt: 3, // explicit user override starts a fresh review interval
    });
  });

  it("a set_status override is transient — the next signal recomputes status from counts", () => {
    const events = [
      sig("error", 1),
      manual("set_status", 2, { status: "known" }),
      sig("error", 3),
    ];
    // override known at t=2, then a second error (seen2/err2, <3 seen) recomputes to learning.
    expect(foldMasteryAccounting(events)).toMatchObject({
      seenCount: 2,
      errorCount: 2,
      status: "learning",
      lastSeenAt: 3,
    });
  });

  it("a trailing non-known set_status override sticks without moving the retrieval anchor", () => {
    const events = [
      sig("error", 1),
      manual("set_status", 2, { status: "struggling" }),
    ];
    expect(foldMasteryAccounting(events)).toEqual({
      seenCount: 1,
      errorCount: 1,
      status: "struggling",
      lastSeenAt: 2,
      lastRetrievedAt: 1, // the error at t=1; set_status at t=2 doesn't advance the retrieval anchor
    });
  });

  it("a trailing set_status known override starts a fresh review interval", () => {
    const events = [manual("set_status", 2, { status: "known" })];
    expect(foldMasteryAccounting(events)).toEqual({
      seenCount: 0,
      errorCount: 0,
      status: "known",
      lastSeenAt: 2,
      lastRetrievedAt: 2,
    });
  });

  it("replays create_mastery_item seeds from its payload", () => {
    const events = [
      manual("create_mastery_item", 1, {
        status: "struggling",
        seenCount: 1,
        errorCount: 1,
      }),
      sig("correct", 2),
    ];
    // seeded seen1/err1, then a correct → seen2/err1 (still learning, <3 seen).
    expect(foldMasteryAccounting(events)).toMatchObject({
      seenCount: 2,
      errorCount: 1,
      status: "learning",
      lastSeenAt: 2,
    });
  });

  it("treats merge as count-neutral — summed counts come from the rewritten signal events", () => {
    const events = [
      sig("correct", 1),
      sig("correct", 2),
      manual("merge_mastery_items", 3, { sourceKey: "a", targetKey: "b" }),
      sig("correct", 4),
    ];
    expect(foldMasteryAccounting(events)).toMatchObject({
      seenCount: 3,
      errorCount: 0,
      status: "known",
      lastSeenAt: 4,
    });
  });

  it("a projection baseline resets all accounting after legacy history", () => {
    const events = [
      sig("error", 1),
      manual("merge_mastery_items", 2),
      manual("projection_baseline", 3, {
        status: "known",
        seenCount: 8,
        errorCount: 1,
        lastSeenAt: 20,
        lastRetrievedAt: 18,
      }),
      sig("error", 21),
    ];
    expect(foldMasteryAccounting(events)).toEqual({
      seenCount: 9,
      errorCount: 2,
      status: "learning",
      lastSeenAt: 21,
      lastRetrievedAt: 21,
    });
  });

  it("is empty-safe", () => {
    expect(foldMasteryAccounting([])).toEqual({
      seenCount: 0,
      errorCount: 0,
      status: "learning",
      lastSeenAt: 0,
      lastRetrievedAt: null,
    });
  });
});

describe("retention", () => {
  const day = 24 * 60 * 60 * 1000;
  const sig = (
    kind: SignalKind,
    createdAt: number,
    source: MasteryEventLike["source"] = "review",
    payloadJson: string | null = null,
  ): MasteryEventLike => ({ kind, createdAt, source, payloadJson });

  it("more correct evidence yields higher strength", () => {
    const weak = retentionStrengthDays({
      seenCount: 3,
      errorCount: 2,
      status: "struggling",
      lastSeenAt: 0,
    });
    const strong = retentionStrengthDays({
      seenCount: 8,
      errorCount: 1,
      status: "known",
      lastSeenAt: 0,
    });
    expect(strong).toBeGreaterThan(weak);
  });

  it("uses event-derived stability when the scheduler provides it", () => {
    const countWeakButEventStable = retentionStrengthDays({
      seenCount: 3,
      errorCount: 2,
      status: "struggling",
      lastSeenAt: 0,
      stabilityDays: 20,
    });
    const countStrongButEventWeak = retentionStrengthDays({
      seenCount: 8,
      errorCount: 0,
      status: "known",
      lastSeenAt: 0,
      stabilityDays: 2,
    });
    expect(countWeakButEventStable).toBeGreaterThan(countStrongButEventWeak);
  });

  it("FSRS-lite gives spaced successes more stability than massed successes", () => {
    const massed = foldRetentionModel([
      sig("correct", 1_000),
      sig("correct", 1_000 + day),
      sig("correct", 1_000 + 2 * day),
    ]);
    const spaced = foldRetentionModel([
      sig("correct", 1_000),
      sig("correct", 1_000 + 10 * day),
      sig("correct", 1_000 + 20 * day),
    ]);
    expect(spaced.stabilityDays).toBeGreaterThan(massed.stabilityDays);
  });

  it("FSRS-lite treats assisted correct evidence as exposure, not recall stability", () => {
    const assisted = sig(
      "correct",
      1_000,
      "review",
      JSON.stringify({
        evidence_context: {
          modality: "writing",
          assistance: "model",
          elicitation: "review_task",
          outcome: "correct",
        },
      }),
    );
    expect(foldRetentionModel([assisted])).toEqual({
      stabilityDays: 0,
      difficulty: 0.5,
      lastRetrievedAt: null,
    });
  });

  it("FSRS-lite reduces stability and raises difficulty after a failed recall", () => {
    const beforeLapse = foldRetentionModel([
      sig("correct", 1_000),
      sig("correct", 1_000 + 10 * day),
    ]);
    const afterLapse = foldRetentionModel([
      sig("correct", 1_000),
      sig("correct", 1_000 + 10 * day),
      sig("error", 1_000 + 20 * day),
    ]);
    expect(afterLapse.stabilityDays).toBeLessThan(beforeLapse.stabilityDays);
    expect(afterLapse.difficulty).toBeGreaterThan(beforeLapse.difficulty);
  });

  it("event-derived difficulty contributes to due priority", () => {
    const base = {
      seenCount: 6,
      errorCount: 1,
      status: "learning" as const,
      lastSeenAt: 1_000,
      lastRetrievedAt: 1_000,
      stabilityDays: 5,
    };
    expect(
      dueReviewScore({ ...base, difficulty: 0.9 }, 1_000 + 3 * day),
    ).toBeGreaterThan(
      dueReviewScore({ ...base, difficulty: 0.2 }, 1_000 + 3 * day),
    );
  });

  it("FSRS-lite starts a fresh retention interval for manual known overrides", () => {
    const model = foldRetentionModel([
      sig(
        "correct",
        5_000,
        "manual",
        JSON.stringify({ manual_action: "set_status", status: "known" }),
      ),
    ]);
    expect(model.lastRetrievedAt).toBe(5_000);
    expect(model.stabilityDays).toBeGreaterThan(0);
  });

  it("decays over time", () => {
    const input = {
      seenCount: 4,
      errorCount: 1,
      status: "learning" as const,
      lastSeenAt: 1_000,
      lastRetrievedAt: 1_000,
    };
    expect(retentionScore(input, 1_000 + day)).toBeGreaterThan(
      retentionScore(input, 1_000 + 10 * day),
    );
  });

  it("decays from the last retrieval, not from passive exposure", () => {
    const base = { seenCount: 5, errorCount: 0, status: "known" as const };
    const now = 1_000 + 30 * day;
    // Retrieved 30 days ago, but merely re-exposed yesterday: decay must follow the retrieval.
    const fromRetrieval = retentionScore(
      { ...base, lastSeenAt: 1_000 + 29 * day, lastRetrievedAt: 1_000 },
      now,
    );
    // No retrieval recorded → the item has no demonstrated recall strength.
    const exposureOnly = retentionScore(
      { ...base, lastSeenAt: 1_000 + 29 * day },
      now,
    );
    expect(exposureOnly).toBe(0);
    expect(fromRetrieval).toBeGreaterThan(exposureOnly);
  });

  it("treats an exposure-only item as having no retrieval strength", () => {
    const input = {
      seenCount: 4,
      errorCount: 1,
      status: "learning" as const,
      lastSeenAt: 1_000,
    };
    expect(retentionScore(input, 1_000 + day)).toBe(0);
    expect(
      retentionScore({ ...input, lastRetrievedAt: 1_000 }, 1_000 + day),
    ).toBeGreaterThan(0);
  });

  it("resurfaces a decayed 'known' item but keeps a freshly-known one retired", () => {
    const known = (lastSeenAt: number) => ({
      key: "vocab:receipt",
      label: "receipt",
      type: "vocab",
      status: "known" as const,
      example: null,
      notes: null,
      seenCount: 8,
      errorCount: 0,
      lastSeenAt,
      lastRetrievedAt: lastSeenAt,
    });
    const now = 1_000_000_000;
    // Just reviewed → still well-remembered → stays out of the queue.
    expect(rankReviewDue([known(now - 1 * day)], now, 5)).toHaveLength(0);
    // Untouched for ~6 weeks → recall has faded → comes back for review.
    expect(rankReviewDue([known(now - 42 * day)], now, 5)).toHaveLength(1);
  });

  it("keeps every non-known item review-eligible regardless of retention", () => {
    const now = 1_000_000_000;
    const fresh = {
      key: "grammar:articles",
      label: "articles",
      type: "grammar",
      status: "learning" as const,
      example: null,
      notes: null,
      seenCount: 1,
      errorCount: 0,
      lastSeenAt: now - 1 * day, // recent → high retention, but not "known"
    };
    expect(rankReviewDue([fresh], now, 5)).toHaveLength(1);
  });

  it("ranks the more-overdue item first and respects the limit", () => {
    const now = 1_000_000_000;
    const base = {
      type: "vocab",
      status: "learning" as const,
      example: null,
      notes: null,
      seenCount: 4,
      errorCount: 1,
    };
    const stale = { ...base, key: "a", label: "a", lastSeenAt: now - 30 * day };
    const recent = { ...base, key: "b", label: "b", lastSeenAt: now - 2 * day };
    const ranked = rankReviewDue([recent, stale], now, 1);
    expect(ranked.map((r) => r.key)).toEqual(["a"]);
  });

  it("when equally overdue, the item with higher error rate has a higher due score", () => {
    const now = 1_000 + 7 * day;
    const correctLeaning = {
      seenCount: 6,
      errorCount: 1,
      status: "learning" as const,
      lastSeenAt: 1_000,
    };
    const errorLeaning = {
      seenCount: 6,
      errorCount: 5,
      status: "struggling" as const,
      lastSeenAt: 1_000,
    };
    expect(dueReviewScore(errorLeaning, now)).toBeGreaterThan(
      dueReviewScore(correctLeaning, now),
    );
  });
});

describe("deriveSignals", () => {
  const analysis: TutorAnalysis = {
    is_correct: false,
    corrected: "I have an apple.",
    natural: "I have an apple.",
    issues: [
      {
        category: "grammar",
        span_original: "a apple",
        span_corrected: "an apple",
        explanation: "...",
        severity: "minor",
        mastery_key: "grammar:article_usage",
        mastery_label: "Article usage",
        mastery_type: "grammar",
      },
    ],
    mastery_updates: [
      {
        key: "vocab:apple",
        label: "apple",
        type: "vocab",
        signal: "introduced",
      },
    ],
    expression_gap: null,
  };

  it("issues → error signals; mastery_updates → their declared signals", () => {
    const sigs = deriveSignals(analysis);
    expect(sigs).toHaveLength(2);
    expect(sigs[0]).toMatchObject({
      key: "grammar:article_usage",
      kind: "error",
      example: "a apple",
      payload: {
        issue: expect.objectContaining({
          mastery_key: "grammar:article_usage",
        }),
      },
    });
    expect(sigs[1]).toMatchObject({
      key: "vocab:apple",
      kind: "introduced",
      payload: {
        mastery_update: expect.objectContaining({ key: "vocab:apple" }),
      },
    });
  });

  it("temporary fast-correction keys never become mastery signals", () => {
    const quickOnly: TutorAnalysis = {
      ...analysis,
      issues: [
        {
          ...analysis.issues[0],
          mastery_key: `${TEMPORARY_TUTOR_KEY_PREFIX}grammar_1`,
        },
      ],
      mastery_updates: [
        {
          key: `${TEMPORARY_TUTOR_KEY_PREFIX}introduced_1`,
          label: "temporary",
          type: "grammar",
          signal: "introduced",
        },
      ],
      expression_gap: {
        mastery_key: `${TEMPORARY_TUTOR_KEY_PREFIX}gap`,
        mastery_label: "temporary gap",
        original: "怎么说",
        target_expression: "How do I say it?",
        explanation: "...",
        key_items: [
          {
            text: "How do I say",
            gloss: "怎么说",
            mastery_key: `${TEMPORARY_TUTOR_KEY_PREFIX}gap_item`,
            mastery_label: "temporary item",
            mastery_type: "grammar",
          },
        ],
      },
    };

    expect(deriveSignals(quickOnly)).toEqual([]);
  });

  it("same key in both issues and mastery_updates → error takes priority, no duplicate", () => {
    const dup: TutorAnalysis = {
      is_correct: false,
      corrected: "...",
      natural: "...",
      issues: [
        {
          category: "grammar",
          span_original: "a apple",
          span_corrected: "an apple",
          explanation: "...",
          severity: "minor",
          mastery_key: "grammar:article_usage",
          mastery_label: "Article usage",
          mastery_type: "grammar",
        },
      ],
      mastery_updates: [
        {
          key: "grammar:article_usage", // same key reported correct again — should be discarded
          label: "Article usage",
          type: "grammar",
          signal: "correct",
        },
        {
          key: "vocab:apple",
          label: "apple",
          type: "vocab",
          signal: "introduced",
        },
        {
          key: "vocab:apple", // duplicate update — should be deduplicated
          label: "apple",
          type: "vocab",
          signal: "introduced",
        },
      ],
      expression_gap: null,
    };
    const sigs = deriveSignals(dup);
    expect(sigs).toHaveLength(2);
    expect(sigs[0]).toMatchObject({
      key: "grammar:article_usage",
      kind: "error",
    });
    expect(sigs[1]).toMatchObject({ key: "vocab:apple", kind: "introduced" });
  });

  it("expression_gap → records a gap signal (stores original sentence), key_items go as introduced", () => {
    const withGap: TutorAnalysis = {
      is_correct: true,
      corrected: "",
      natural: "",
      issues: [],
      mastery_updates: [],
      expression_gap: {
        mastery_key: "gap:decline_request_politely",
        mastery_label: "Politely declining a request",
        original: "I want to decline this request politely",
        target_expression:
          "I'd rather not take this on right now, but I could help later.",
        explanation:
          "Use 'I'd rather not ___, but ___' to soften the refusal and offer an alternative.",
        key_items: [
          {
            text: "I'd rather not",
            gloss: "I'd prefer not to",
            mastery_key: "collocation:would_rather_not",
            mastery_label: "would rather not",
            mastery_type: "collocation",
          },
        ],
      },
    };
    const sigs = deriveSignals(withGap);
    expect(sigs).toHaveLength(2);
    expect(sigs[0]).toMatchObject({
      key: "gap:decline_request_politely",
      type: "expression_gap",
      kind: "gap",
      example: "I want to decline this request politely",
      note: "I'd rather not take this on right now, but I could help later.",
      payload: {
        expression_gap: expect.objectContaining({
          mastery_key: "gap:decline_request_politely",
        }),
      },
    });
    expect(sigs[1]).toMatchObject({
      key: "collocation:would_rather_not",
      kind: "introduced",
      payload: {
        key_item: expect.objectContaining({
          mastery_key: "collocation:would_rather_not",
        }),
        expression_gap_key: "gap:decline_request_politely",
      },
    });
  });
});
