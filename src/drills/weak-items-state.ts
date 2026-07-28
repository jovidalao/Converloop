import type { TutorAnalysis } from "../agents/schema";
import { type EvidenceContextInput, normalizeKey } from "../db/mastery-logic";
import type { ReviewDrillItem } from "./types";

export const WEAK_ITEMS_REQUIRED_SUCCESSES = 2;
export const WEAK_ITEMS_MAX_ATTEMPTS = 3;

export type WeakItemsAttemptOutcome =
  | "independent_correct"
  | "assisted_correct"
  | "error"
  | "partial"
  | "key_mismatch";

export interface WeakItemsAttempt {
  turnId: string;
  targetKey: string;
  assistance: NonNullable<ReviewDrillItem["assistance"]>;
  outcome: WeakItemsAttemptOutcome;
}

export const WEAK_ITEMS_ATTEMPT_METADATA_KEY = "__weak_items_attempt";
export const WEAK_ITEMS_ATTEMPT_METADATA_SCHEMA =
  "converloop/weak-items-attempt@2";

export type WeakItemsBookkeepingStatus = "pending" | "applied";
export type WeakItemsSessionBlockReason = "restart" | "tutor_disabled";

export function weakItemsSessionBlockReason(
  snapshotLanguageScope: string | null,
  currentLanguageScope: string,
  tutorEnabled: boolean,
): WeakItemsSessionBlockReason | null {
  if (
    !snapshotLanguageScope ||
    snapshotLanguageScope !== currentLanguageScope
  ) {
    return "restart";
  }
  return tutorEnabled ? null : "tutor_disabled";
}

export async function settleWeakItemsBookkeeping(
  recordOnce: () => Promise<void>,
  markApplied: () => Promise<void>,
): Promise<void> {
  await recordOnce();
  await markApplied();
}

export interface WeakItemsAttemptMetadata {
  schema: typeof WEAK_ITEMS_ATTEMPT_METADATA_SCHEMA;
  targetKey: string;
  assistance: WeakItemsAttempt["assistance"];
  outcome: WeakItemsAttemptOutcome;
  bookkeeping: WeakItemsBookkeepingStatus;
  evidenceContext: EvidenceContextInput;
}

const ASSISTANCE_VALUES = new Set<WeakItemsAttempt["assistance"]>([
  "none",
  "intent",
  "keyword",
  "replay",
  "sentence_starter",
  "model",
  "copy",
]);
const OUTCOME_VALUES = new Set<WeakItemsAttemptOutcome>([
  "independent_correct",
  "assisted_correct",
  "error",
  "partial",
  "key_mismatch",
]);

export function weakItemsAttemptMetadata(
  attempt: WeakItemsAttempt,
  evidenceContext: EvidenceContextInput = {
    modality: "writing",
    assistance: attempt.assistance,
    elicitation: "review_task",
  },
  bookkeeping: WeakItemsBookkeepingStatus = "pending",
): WeakItemsAttemptMetadata {
  return {
    schema: WEAK_ITEMS_ATTEMPT_METADATA_SCHEMA,
    targetKey: attempt.targetKey,
    assistance: attempt.assistance,
    outcome: attempt.outcome,
    bookkeeping,
    evidenceContext: { ...evidenceContext, assistance: attempt.assistance },
  };
}

export function parseWeakItemsAttemptMetadata(
  analysisJson: string | null,
  turnId: string,
):
  | (WeakItemsAttempt & {
      bookkeeping: WeakItemsBookkeepingStatus;
      evidenceContext: EvidenceContextInput;
    })
  | null {
  if (!analysisJson) return null;
  try {
    const root = JSON.parse(analysisJson) as Record<string, unknown>;
    const raw = root[WEAK_ITEMS_ATTEMPT_METADATA_KEY];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const metadata = raw as Partial<WeakItemsAttemptMetadata>;
    if (
      metadata.schema !== WEAK_ITEMS_ATTEMPT_METADATA_SCHEMA ||
      typeof metadata.targetKey !== "string" ||
      !metadata.targetKey.trim() ||
      !ASSISTANCE_VALUES.has(
        metadata.assistance as WeakItemsAttempt["assistance"],
      ) ||
      !OUTCOME_VALUES.has(metadata.outcome as WeakItemsAttemptOutcome) ||
      (metadata.bookkeeping !== "pending" &&
        metadata.bookkeeping !== "applied") ||
      !metadata.evidenceContext ||
      typeof metadata.evidenceContext !== "object" ||
      metadata.evidenceContext.assistance !== metadata.assistance
    ) {
      return null;
    }
    return {
      turnId,
      targetKey: metadata.targetKey,
      assistance: metadata.assistance as WeakItemsAttempt["assistance"],
      outcome: metadata.outcome as WeakItemsAttemptOutcome,
      bookkeeping: metadata.bookkeeping,
      evidenceContext: metadata.evidenceContext,
    };
  } catch {
    return null;
  }
}

export interface WeakItemsItemProgress {
  key: string;
  attempts: number;
  consecutiveIndependentCorrect: number;
  status: "pending" | "active" | "passed" | "attempt_limit";
}

export interface WeakItemsState {
  schema: "converloop/weak-items-state@1";
  status: "active" | "complete";
  currentIndex: number | null;
  items: WeakItemsItemProgress[];
  processedTurnIds: string[];
  previousAttempt: WeakItemsAttempt | null;
}

const INDEPENDENT_ASSISTANCE = new Set<
  NonNullable<ReviewDrillItem["assistance"]>
>(["none", "intent", "keyword"]);

const ASSISTANCE_STRENGTH: Record<
  NonNullable<ReviewDrillItem["assistance"]>,
  number
> = {
  none: 0,
  intent: 1,
  keyword: 2,
  replay: 2,
  sentence_starter: 3,
  model: 4,
  copy: 5,
};

export function strongerWeakItemAssistance(
  planned: NonNullable<ReviewDrillItem["assistance"]>,
  actual: NonNullable<ReviewDrillItem["assistance"]>,
): NonNullable<ReviewDrillItem["assistance"]> {
  return ASSISTANCE_STRENGTH[actual] > ASSISTANCE_STRENGTH[planned]
    ? actual
    : planned;
}

export function weakItemAssistance(
  item: ReviewDrillItem,
): NonNullable<ReviewDrillItem["assistance"]> {
  return item.assistance ?? "none";
}

/**
 * Intent and keyword cues still require the learner to retrieve the target-language
 * form. Sentence starters, models and copies expose that form, so their successes
 * are useful evidence but cannot advance the independent-retrieval streak.
 */
export function isIndependentWeakItemAssistance(
  assistance: NonNullable<ReviewDrillItem["assistance"]>,
): boolean {
  return INDEPENDENT_ASSISTANCE.has(assistance);
}

export function initialWeakItemsState(
  items: ReviewDrillItem[],
): WeakItemsState {
  return {
    schema: "converloop/weak-items-state@1",
    status: items.length > 0 ? "active" : "complete",
    currentIndex: items.length > 0 ? 0 : null,
    items: items.map((item, index) => ({
      key: item.key,
      attempts: 0,
      consecutiveIndependentCorrect: 0,
      status: index === 0 ? "active" : "pending",
    })),
    processedTurnIds: [],
    previousAttempt: null,
  };
}

function tiedToKey(value: string, targetKey: string): boolean {
  return normalizeKey(value) === normalizeKey(targetKey);
}

export function gradePinnedWeakItem(
  analysis: TutorAnalysis,
  target: ReviewDrillItem,
  turnId: string,
  actualAssistance: NonNullable<ReviewDrillItem["assistance"]> = "none",
): WeakItemsAttempt {
  const assistance = strongerWeakItemAssistance(
    weakItemAssistance(target),
    actualAssistance,
  );
  const targetHasError =
    analysis.issues.some((issue) => tiedToKey(issue.mastery_key, target.key)) ||
    (analysis.expression_gap !== null &&
      (tiedToKey(analysis.expression_gap.mastery_key, target.key) ||
        analysis.expression_gap.key_items.some((item) =>
          tiedToKey(item.mastery_key, target.key),
        )));
  const targetHasCorrect = analysis.mastery_updates.some(
    (update) =>
      update.signal === "correct" && tiedToKey(update.key, target.key),
  );
  const mentionsAnotherTrackedKey =
    analysis.issues.length > 0 ||
    analysis.mastery_updates.some((update) => update.signal === "correct") ||
    analysis.expression_gap !== null;

  let outcome: WeakItemsAttemptOutcome;
  if (targetHasError) outcome = "error";
  else if (targetHasCorrect) {
    outcome = isIndependentWeakItemAssistance(assistance)
      ? "independent_correct"
      : "assisted_correct";
  } else if (mentionsAnotherTrackedKey) outcome = "key_mismatch";
  else outcome = "partial";

  return {
    turnId,
    targetKey: target.key,
    assistance,
    outcome,
  };
}

/** Return only pinned-key observations for source=review bookkeeping. */
export function analysisForPinnedWeakItem(
  analysis: TutorAnalysis,
  target: ReviewDrillItem,
): TutorAnalysis {
  const targetKey = target.key;
  const directPinnedIssue = analysis.issues.find((issue) =>
    tiedToKey(issue.mastery_key, target.key),
  );
  const expressionGap = analysis.expression_gap;
  const pinnedGapItem = expressionGap?.key_items.find((item) =>
    tiedToKey(item.mastery_key, targetKey),
  );
  // A gap key-item is negative retrieval evidence for that pinned item. The
  // generic projector normally treats gap key-items as newly introduced, so
  // project it as a pinned issue instead; this keeps grade and ledger aligned.
  const pinnedIssue = directPinnedIssue
    ? directPinnedIssue
    : pinnedGapItem
      ? [
          {
            category:
              pinnedGapItem.mastery_type === "grammar"
                ? ("grammar" as const)
                : pinnedGapItem.mastery_type === "collocation"
                  ? ("collocation" as const)
                  : ("word_choice" as const),
            span_original: expressionGap?.original ?? "",
            span_corrected: pinnedGapItem.text,
            explanation: expressionGap?.explanation ?? "",
            severity: "moderate" as const,
            mastery_key: pinnedGapItem.mastery_key,
            mastery_label: pinnedGapItem.mastery_label,
            mastery_type: pinnedGapItem.mastery_type,
          },
        ][0]
      : null;
  const pinnedIssues = pinnedIssue ? [pinnedIssue] : [];
  const pinnedGap =
    expressionGap &&
    tiedToKey(expressionGap.mastery_key, targetKey) &&
    !pinnedGapItem
      ? {
          ...expressionGap,
          key_items: expressionGap.key_items.filter((item) =>
            tiedToKey(item.mastery_key, targetKey),
          ),
        }
      : null;
  const pinnedHasError = pinnedIssues.length > 0 || pinnedGap !== null;
  const pinnedCorrect = analysis.mastery_updates.find(
    (update) =>
      !pinnedHasError &&
      update.signal === "correct" &&
      tiedToKey(update.key, targetKey),
  );
  const fallbackType = [
    "vocab",
    "grammar",
    "collocation",
    "error_pattern",
    "expression_gap",
  ].includes(target.type)
    ? (target.type as TutorAnalysis["mastery_updates"][number]["type"])
    : "error_pattern";

  return {
    ...analysis,
    issues: pinnedIssues,
    mastery_updates: pinnedCorrect
      ? [pinnedCorrect]
      : !pinnedHasError && !pinnedGap
        ? [
            {
              key: target.key,
              label: target.label,
              type: fallbackType,
              signal: "introduced",
            },
          ]
        : [],
    expression_gap: pinnedGap,
    highlight: null,
  };
}

export function applyWeakItemsAttempt(
  state: WeakItemsState,
  attempt: WeakItemsAttempt,
): WeakItemsState {
  if (
    state.status === "complete" ||
    state.currentIndex === null ||
    state.processedTurnIds.includes(attempt.turnId)
  ) {
    return state;
  }

  const active = state.items[state.currentIndex];
  if (!active || !tiedToKey(active.key, attempt.targetKey)) return state;

  const attempts = active.attempts + 1;
  const consecutiveIndependentCorrect =
    attempt.outcome === "independent_correct"
      ? active.consecutiveIndependentCorrect + 1
      : 0;
  const passed = consecutiveIndependentCorrect >= WEAK_ITEMS_REQUIRED_SUCCESSES;
  const exhausted = !passed && attempts >= WEAK_ITEMS_MAX_ATTEMPTS;
  const advance = passed || exhausted;
  const nextIndex = advance ? state.currentIndex + 1 : state.currentIndex;
  const complete = nextIndex >= state.items.length;

  return {
    ...state,
    status: complete ? "complete" : "active",
    currentIndex: complete ? null : nextIndex,
    processedTurnIds: [...state.processedTurnIds, attempt.turnId],
    previousAttempt: attempt,
    items: state.items.map((item, index) => {
      if (index === state.currentIndex) {
        return {
          ...item,
          attempts,
          consecutiveIndependentCorrect,
          status: passed ? "passed" : exhausted ? "attempt_limit" : "active",
        };
      }
      if (advance && index === nextIndex) return { ...item, status: "active" };
      return item;
    }),
  };
}

export function reconstructWeakItemsState(
  items: ReviewDrillItem[],
  attempts: WeakItemsAttempt[],
): WeakItemsState {
  return attempts.reduce(applyWeakItemsAttempt, initialWeakItemsState(items));
}

export interface StoredWeakItemsTurn {
  id: string;
  analysisJson: string | null;
  origin: string;
  userInput: string;
  excludeFromContext: boolean;
  copiedFromTurnId: string | null;
}

export interface WeakItemsStoredInspection {
  state: WeakItemsState;
  pending: Array<
    WeakItemsAttempt & {
      bookkeeping: "pending";
      evidenceContext: EvidenceContextInput;
    }
  >;
  hasLegacyAttempt: boolean;
}

function isEligibleStoredAttempt(turn: StoredWeakItemsTurn): boolean {
  return (
    turn.origin === "user_authored" &&
    !!turn.userInput.trim() &&
    !turn.excludeFromContext &&
    turn.copiedFromTurnId === null
  );
}

export function inspectWeakItemsStoredTurns(
  items: ReviewDrillItem[],
  turns: StoredWeakItemsTurn[],
): WeakItemsStoredInspection {
  let state = initialWeakItemsState(items);
  const pending: WeakItemsStoredInspection["pending"] = [];
  let hasLegacyAttempt = false;
  for (const turn of turns) {
    if (!isEligibleStoredAttempt(turn)) continue;
    const record = parseWeakItemsAttemptMetadata(turn.analysisJson, turn.id);
    if (!record) {
      hasLegacyAttempt = true;
      continue;
    }
    if (record.bookkeeping === "pending") {
      pending.push({ ...record, bookkeeping: "pending" });
      continue;
    }
    state = applyWeakItemsAttempt(state, record);
  }
  return { state, pending, hasLegacyAttempt };
}

export function reconstructWeakItemsStateFromStoredTurns(
  items: ReviewDrillItem[],
  turns: StoredWeakItemsTurn[],
): WeakItemsState {
  return inspectWeakItemsStoredTurns(items, turns).state;
}

export function setWeakItemsBookkeepingStatusInJson(
  analysisJson: string,
  status: WeakItemsBookkeepingStatus,
): string {
  const root = JSON.parse(analysisJson) as Record<string, unknown>;
  const raw = root[WEAK_ITEMS_ATTEMPT_METADATA_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Weak-item attempt metadata is missing");
  }
  root[WEAK_ITEMS_ATTEMPT_METADATA_KEY] = { ...raw, bookkeeping: status };
  return JSON.stringify(root);
}

export function currentWeakItem(
  items: ReviewDrillItem[],
  state: WeakItemsState,
): ReviewDrillItem | null {
  return state.currentIndex === null
    ? null
    : (items[state.currentIndex] ?? null);
}
