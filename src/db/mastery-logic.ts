import type { TutorAnalysis } from "../agents/schema";
import type { MasteryStatus, MasteryType, SignalKind } from "./mastery-values";

export type {
  MasteryStatus,
  MasteryType,
  SignalKind,
} from "./mastery-values";

// Pure logic: no DB or native APIs, unit-testable. LLM provides discrete signals;
// this code computes counts/status.
// "gap" = user could not produce in the target language (native language/mixed), distinct from "error" (produced but incorrectly).

export interface Signal {
  key: string;
  label: string;
  type: MasteryType;
  kind: SignalKind;
  example?: string;
  note?: string; // additionally stored in mastery_item.notes (e.g. the idiomatic phrasing for an expression gap)
  payload?: unknown; // raw structured evidence, written to mastery_event for auditing / recomputation
  evidenceContext?: EvidenceContext;
}

export type EvidenceModality = "writing" | "speaking" | "listening" | "reading";
export type EvidenceAssistance =
  | "none"
  | "intent"
  | "keyword"
  | "replay"
  | "sentence_starter"
  | "model"
  | "copy";
export type EvidenceElicitation = "spontaneous" | "targeted" | "review_task";
export type EvidenceOutcome =
  | "correct"
  | "partial"
  | "error"
  | "self_repaired"
  | "introduced";

export interface EvidenceContext {
  modality: EvidenceModality;
  assistance: EvidenceAssistance;
  elicitation: EvidenceElicitation;
  outcome: EvidenceOutcome;
  contextId?: string;
  responseLatencyMs?: number;
}

export type EvidenceContextInput = Omit<EvidenceContext, "outcome"> & {
  outcome?: EvidenceOutcome;
};

export function evidenceOutcomeForSignal(kind: SignalKind): EvidenceOutcome {
  if (kind === "correct") return "correct";
  if (kind === "introduced") return "introduced";
  return "error";
}

export interface MasteryCounters {
  seenCount: number;
  errorCount: number;
  status: MasteryStatus;
  lastSeenAt: number;
}

export interface RetentionInput {
  seenCount: number;
  errorCount: number;
  status: MasteryStatus;
  lastSeenAt: number;
  // Optional event-derived recall stability. When present, scheduling uses it instead of the older
  // count-derived heuristic; the fallback keeps legacy callers/test fixtures simple.
  stabilityDays?: number | null;
  difficulty?: number | null;
  // When the learner last actively retrieved this item (correct/error/gap). Existing rows are migration-
  // backfilled from lastSeenAt; null means the item has only been exposed and has no retrieval strength.
  lastRetrievedAt?: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

// mastery_key is the foundation of the mastery system: the same error type across sentences must use the same key.
// LLMs occasionally drift in casing/spacing (grammar:Article usage ↔ grammar:article_usage);
// without normalization this silently forks into two records and dilutes the counts.
// Normalize at the code boundary before writing (deriveSignals is the mandatory path for all signals).
export function normalizeKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/_*:_*/g, ":") // no underscores around colons (type prefix separator)
    .replace(/^_|_$/g, "");
}

export const TEMPORARY_TUTOR_KEY_PREFIX = "quick:";

export function isTemporaryTutorKey(key: string): boolean {
  return normalizeKey(key).startsWith(TEMPORARY_TUTOR_KEY_PREFIX);
}

export function statusFromCounts(
  seenCount: number,
  errorCount: number,
): MasteryStatus {
  if (seenCount < 3) return "learning";
  const errRate = errorCount / seenCount;
  if (errRate > 0.4) return "struggling";
  if (errRate < 0.15) return "known";
  return "learning";
}

export function effectiveMasteryStatus(
  computedStatus: MasteryStatus,
  statusOverride?: MasteryStatus | null,
): MasteryStatus {
  return statusOverride ?? computedStatus;
}

function countBasedRetentionStrengthDays(input: RetentionInput): number {
  const correctCount = Math.max(0, input.seenCount - input.errorCount);
  const accuracy = input.seenCount > 0 ? correctCount / input.seenCount : 0;
  const statusBoost =
    input.status === "known" ? 4 : input.status === "learning" ? 1 : 0;
  const raw =
    1 +
    correctCount * 1.6 +
    accuracy * 2 +
    statusBoost -
    input.errorCount * 0.5;
  return clamp(raw, 0.75, 30);
}

export function retentionStrengthDays(input: RetentionInput): number {
  if (
    typeof input.stabilityDays === "number" &&
    Number.isFinite(input.stabilityDays) &&
    input.stabilityDays > 0
  ) {
    return clamp(input.stabilityDays, 0.75, 60);
  }
  return countBasedRetentionStrengthDays(input);
}

export function retentionScore(
  input: RetentionInput,
  now: number = Date.now(),
): number {
  // Decay from the last active retrieval; passive exposure (which only moves lastSeenAt) must not reset
  // the forgetting clock. NULL is an explicit "never retrieved", so retention starts at zero.
  const anchor = input.lastRetrievedAt;
  if (typeof anchor !== "number" || !Number.isFinite(anchor) || anchor <= 0)
    return 0;
  const elapsedDays = Math.max(0, (now - anchor) / DAY_MS);
  return clamp(Math.exp(-elapsedDays / retentionStrengthDays(input)), 0, 1);
}

export function dueReviewScore(
  input: RetentionInput,
  now: number = Date.now(),
): number {
  const retention = retentionScore(input, now);
  const errorRate =
    input.seenCount > 0 ? input.errorCount / input.seenCount : 0.5;
  const difficulty =
    typeof input.difficulty === "number" && Number.isFinite(input.difficulty)
      ? clamp(input.difficulty, 0, 1)
      : errorRate;
  const statusNeed =
    input.status === "struggling"
      ? 1.25
      : input.status === "learning"
        ? 1
        : 0.7;
  return (1 - retention) * statusNeed + errorRate * 0.3 + difficulty * 0.1;
}

// A "known" item is re-surfaced for review only once its predicted recall has decayed below this. Fresh
// known items stay retired; genuinely-faded ones come back — the forgetting curve the app already models
// (getReviewDueList previously excluded ALL known items, so decayed-known were never reviewed again, and
// dueReviewScore's known→0.7 branch could never fire). Non-known items are always review-eligible.
// Tunable: higher = re-review known material sooner / more often; lower = only clearly-forgotten items.
export const KNOWN_REVIEW_RETENTION = 0.6;

// Rank review candidates by how overdue they are (dueReviewScore), keeping only items worth surfacing:
// every non-known item, plus known items whose retention has decayed past KNOWN_REVIEW_RETENTION. Pure +
// tested; getReviewDueList is the thin DB wrapper that feeds it rows. Ties break toward lower retention,
// then label, for a stable order.
export function rankReviewDue<T extends RetentionInput & { label: string }>(
  candidates: T[],
  now: number,
  limit: number,
): (T & { retention: number; dueScore: number })[] {
  return candidates
    .map((c) => ({
      ...c,
      retention: retentionScore(c, now),
      dueScore: dueReviewScore(c, now),
    }))
    .filter((c) => c.status !== "known" || c.retention < KNOWN_REVIEW_RETENTION)
    .sort(
      (a, b) =>
        b.dueScore - a.dueScore ||
        a.retention - b.retention ||
        (a.label > b.label ? 1 : -1),
    )
    .slice(0, limit);
}

// Formulas can be tuned later; the key is that they live in code and are testable.
export function applySignal(
  prev: Pick<MasteryCounters, "seenCount" | "errorCount">,
  kind: SignalKind,
  now: number = Date.now(),
): MasteryCounters {
  // introduced = newly surfaced by the teacher/correction — exposure evidence only, not user production evidence.
  // It updates lastSeenAt and keeps the learning item alive, but does not push struggling→known.
  if (kind === "introduced") {
    return {
      seenCount: prev.seenCount,
      errorCount: prev.errorCount,
      status: statusFromCounts(prev.seenCount, prev.errorCount),
      lastSeenAt: now,
    };
  }

  const seenCount = prev.seenCount + 1;
  // gap counts as negative evidence just like error: user could not produce → pushes toward struggling.
  const errorCount =
    prev.errorCount + (kind === "error" || kind === "gap" ? 1 : 0);
  const status = statusFromCounts(seenCount, errorCount);
  return { seenCount, errorCount, status, lastSeenAt: now };
}

export function signalCountsAsRetrieval(
  kind: SignalKind,
  context?: EvidenceContext | null,
): boolean {
  if (kind === "introduced") return false;
  if (kind !== "correct") return true;
  return !["sentence_starter", "model", "copy"].includes(
    context?.assistance ?? "none",
  );
}

export function applyEvidenceSignal(
  prev: Pick<MasteryCounters, "seenCount" | "errorCount">,
  kind: SignalKind,
  context: EvidenceContext | null | undefined,
  now: number = Date.now(),
): MasteryCounters {
  return applySignal(
    prev,
    signalCountsAsRetrieval(kind, context) ? kind : "introduced",
    now,
  );
}

// Minimal projection of a mastery_event row needed to recompute accounting. Pure — no DB.
export interface MasteryEventLike {
  createdAt: number;
  kind: SignalKind;
  source: "tutor" | "review" | "manual";
  payloadJson: string | null;
}

interface ManualActionPayload {
  manual_action?: string;
  status?: MasteryStatus;
  seenCount?: number;
  errorCount?: number;
  lastSeenAt?: number;
  lastRetrievedAt?: number | null;
}

function parseManualAction(
  payloadJson: string | null,
): ManualActionPayload | null {
  if (!payloadJson) return null;
  try {
    const value: unknown = JSON.parse(payloadJson);
    if (value && typeof value === "object" && "manual_action" in value) {
      return value as ManualActionPayload;
    }
  } catch {
    // Malformed payload — treat as an audit-only manual event.
  }
  return null;
}

export function evidenceContextFromPayload(
  payloadJson: string | null,
): EvidenceContext | null {
  if (!payloadJson) return null;
  try {
    const value = JSON.parse(payloadJson) as {
      evidence_context?: EvidenceContext;
    };
    return value.evidence_context ?? null;
  } catch {
    return null;
  }
}

export interface MasteryAccounting extends MasteryCounters {
  // Last active-retrieval time across the evidence timeline (correct/error/gap signals); learner status
  // overrides are intent, not recall evidence, so they never move this clock.
  lastRetrievedAt: number | null;
}

export interface RetentionModel {
  // FSRS-lite state derived from the event ledger. This is intentionally small: no dependency, no optimizer,
  // no 1-4 grade assumption. It only needs to distinguish spaced success, failure/lapse, and assistance.
  stabilityDays: number;
  difficulty: number;
  lastRetrievedAt: number | null;
}

function retentionSeedFromSnapshot(
  action: ManualActionPayload,
): RetentionModel {
  const seenCount = action.seenCount ?? 0;
  const errorCount = action.errorCount ?? 0;
  const status = action.status ?? statusFromCounts(seenCount, errorCount);
  const stabilityDays = countBasedRetentionStrengthDays({
    seenCount,
    errorCount,
    status,
    lastSeenAt: action.lastSeenAt ?? 0,
    lastRetrievedAt: action.lastRetrievedAt,
  });
  const accuracy =
    seenCount > 0 ? Math.max(0, seenCount - errorCount) / seenCount : 0.5;
  return {
    stabilityDays,
    difficulty: clamp(0.85 - accuracy * 0.45 + errorCount * 0.03, 0.15, 0.95),
    lastRetrievedAt: action.lastRetrievedAt ?? null,
  };
}

function applyRetentionAttempt(
  prev: RetentionModel,
  kind: SignalKind,
  createdAt: number,
): RetentionModel {
  const elapsedDays =
    prev.lastRetrievedAt == null
      ? 0
      : Math.max(0, (createdAt - prev.lastRetrievedAt) / DAY_MS);
  const success = kind === "correct";

  if (success) {
    const base = prev.stabilityDays > 0 ? prev.stabilityDays : 1;
    const spacingRatio = elapsedDays > 0 ? elapsedDays / base : 0;
    const spacingGain = clamp(spacingRatio, 0.2, 2.5);
    const nextDifficulty = clamp(prev.difficulty - 0.07, 0.1, 0.95);
    return {
      stabilityDays: clamp(base * (1.15 + spacingGain * 0.28), 0.75, 60),
      difficulty: nextDifficulty,
      lastRetrievedAt: createdAt,
    };
  }

  const base = prev.stabilityDays > 0 ? prev.stabilityDays : 1;
  return {
    stabilityDays: clamp(
      Math.min(base * 0.55, Math.max(0.75, elapsedDays * 0.35)),
      0.75,
      60,
    ),
    difficulty: clamp(prev.difficulty + 0.13, 0.1, 0.95),
    lastRetrievedAt: createdAt,
  };
}

export function foldRetentionModel(events: MasteryEventLike[]): RetentionModel {
  let model: RetentionModel = {
    stabilityDays: 0,
    difficulty: 0.5,
    lastRetrievedAt: null,
  };
  const ordered = [...events].sort((a, b) => a.createdAt - b.createdAt);
  for (const ev of ordered) {
    if (ev.source !== "manual") {
      const context = evidenceContextFromPayload(ev.payloadJson);
      if (signalCountsAsRetrieval(ev.kind, context)) {
        model = applyRetentionAttempt(model, ev.kind, ev.createdAt);
      }
      continue;
    }

    const action = parseManualAction(ev.payloadJson);
    // A projection baseline is an internal migration/rebuild checkpoint, not a
    // learner action. All real manual actions (create, status override, clear,
    // merge audit) are deliberately retention-neutral.
    if (action?.manual_action === "projection_baseline") {
      model = retentionSeedFromSnapshot(action);
    }
  }
  return model;
}

// Older events have no session identity. Replay their original accounting
// until a scoped attempt appears, without inventing a streak from totals.
export function conversationStatus(
  events: MasteryEventLike[],
  initial: MasteryStatus = "learning",
): MasteryStatus | undefined {
  const correct = new Set<string>();
  let legacy = { seenCount: 0, errorCount: 0 };
  let status: MasteryStatus | undefined;
  for (const event of events) {
    if (event.source === "manual") {
      const action = parseManualAction(event.payloadJson);
      if (action?.manual_action === "projection_baseline") {
        correct.clear();
        legacy = {
          seenCount: action.seenCount ?? legacy.seenCount,
          errorCount: action.errorCount ?? legacy.errorCount,
        };
        initial =
          action.status ??
          statusFromCounts(legacy.seenCount, legacy.errorCount);
        status = undefined;
      }
      continue;
    }
    if (
      !signalCountsAsRetrieval(
        event.kind,
        evidenceContextFromPayload(event.payloadJson),
      )
    )
      continue;
    let id: unknown;
    try {
      id = JSON.parse(event.payloadJson ?? "null")?.practiceConversationId;
    } catch {
      id = null;
    }
    if (!id && status === undefined) {
      const counts = applySignal(legacy, event.kind, event.createdAt);
      legacy = counts;
      initial = counts.status;
      continue;
    }
    if (event.kind === "gap" || event.kind === "error") {
      correct.clear();
      initial = "struggling";
      if (status !== undefined || id) status = "struggling";
    } else if (typeof id === "string" && id) {
      correct.add(id);
      status =
        (status ?? initial) === "known" || correct.size >= 3
          ? "known"
          : "learning";
    }
  }
  return status;
}

// PROJECTOR: deterministically recompute an item's accounting snapshot (counts/status/lastSeenAt and the
// retrieval anchor) from its full event timeline. Signal events fold through the SAME applySignal the live
// write uses, so replay and the incremental path can never diverge. Learner/manual actions are audit-only:
// an override expresses intent and must never fabricate evidence, rewrite computed status, or reset
// retention. The sole exception is an internal projection_baseline checkpoint used to migrate incomplete
// legacy histories. User-owned fields (notes / label / example and override metadata) stay on the row.
export function foldMasteryAccounting(
  events: MasteryEventLike[],
): MasteryAccounting {
  let state: MasteryCounters = {
    seenCount: 0,
    errorCount: 0,
    status: "learning",
    lastSeenAt: 0,
  };
  // Only active retrievals (correct/error/gap) advance this — passive exposure (introduced) and manual
  // edits do not, so the forgetting clock isn't reset by merely showing the item again.
  let lastRetrievedAt: number | null = null;
  const ordered = [...events].sort((a, b) => a.createdAt - b.createdAt);
  for (const ev of ordered) {
    if (ev.source !== "manual") {
      const context = evidenceContextFromPayload(ev.payloadJson);
      state = applyEvidenceSignal(
        { seenCount: state.seenCount, errorCount: state.errorCount },
        ev.kind,
        context,
        ev.createdAt,
      );
      if (signalCountsAsRetrieval(ev.kind, context))
        lastRetrievedAt = ev.createdAt;
      continue;
    }
    const action = parseManualAction(ev.payloadJson);
    switch (action?.manual_action) {
      case "projection_baseline":
        state = {
          seenCount: action.seenCount ?? state.seenCount,
          errorCount: action.errorCount ?? state.errorCount,
          status: action.status ?? state.status,
          lastSeenAt: action.lastSeenAt ?? ev.createdAt,
        };
        lastRetrievedAt =
          action.lastRetrievedAt === undefined
            ? lastRetrievedAt
            : action.lastRetrievedAt;
        break;
      default:
        // create/set/mark/clear/merge and unknown manual actions are audit-only. Merge count changes arrive
        // through the key-rewritten evidence events; no manual action advances evidence recency.
        break;
    }
  }
  return {
    ...state,
    status: conversationStatus(ordered) ?? state.status,
    lastRetrievedAt,
  };
}

// issues[] → error signals (span_original treated as real error evidence);
// mastery_updates[] → correct / introduced signals.
// Error signals are derived solely from issues; the LLM must never re-report them via mastery_updates.
export function deriveSignals(analysis: TutorAnalysis): Signal[] {
  const signals: Signal[] = [];
  // Once a key in the same turn is claimed by negative evidence (error/gap) or an earlier signal,
  // subsequent correct/introduced signals must not count it again: otherwise the same message would
  // both report an error and report it correct, inflating seenCount and diluting the error rate.
  // A repeated issue in the same answer is still a single attempt.
  const claimed = new Set<string>();
  for (const issue of analysis.issues) {
    const key = normalizeKey(issue.mastery_key);
    if (isTemporaryTutorKey(key) || claimed.has(key)) continue;
    signals.push({
      key,
      label: issue.mastery_label,
      type: issue.mastery_type,
      kind: "error",
      example: issue.span_original,
      payload: { issue },
    });
    claimed.add(key);
  }
  for (const update of analysis.mastery_updates) {
    const key = normalizeKey(update.key);
    if (isTemporaryTutorKey(key)) continue;
    if (claimed.has(key)) continue; // error takes priority; duplicate updates are also deduplicated
    signals.push({
      key,
      label: update.label,
      type: update.type,
      kind: update.signal,
      example: update.evidence,
      payload: { mastery_update: update },
    });
    claimed.add(key);
  }
  // Expression gap: record a gap signal for the scenario itself (storing the original + idiomatic phrasing); key items go through introduced.
  const gap = analysis.expression_gap;
  if (gap) {
    const gapKey = normalizeKey(gap.mastery_key);
    if (!isTemporaryTutorKey(gapKey) && !claimed.has(gapKey)) {
      signals.push({
        key: gapKey,
        label: gap.mastery_label,
        type: "expression_gap",
        kind: "gap",
        example: gap.original, // most important: the original utterance the user could not produce
        note: gap.target_expression,
        payload: { expression_gap: gap },
      });
      claimed.add(gapKey);
    }
    for (const item of gap.key_items) {
      const key = normalizeKey(item.mastery_key);
      if (isTemporaryTutorKey(key)) continue;
      if (claimed.has(key)) continue;
      signals.push({
        key,
        label: item.mastery_label,
        type: item.mastery_type,
        kind: "introduced",
        example: item.text,
        payload: { key_item: item, expression_gap_key: gapKey },
      });
      claimed.add(key);
    }
  }
  return signals;
}
