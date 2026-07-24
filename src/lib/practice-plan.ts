import type { EvidenceAssistance, EvidenceContext } from "../db/mastery-logic";

export type RetrievalStage = "cued" | "free" | "transfer";
export type ContextStrategy =
  | "practical_scenario"
  | "contrast"
  | "new_scenario"
  | "cross_topic";

export interface PracticePlan {
  retrievalStage: RetrievalStage;
  assistance: EvidenceAssistance;
  contextStrategy: ContextStrategy;
  reason:
    | "needs_first_retrieval"
    | "repeated_errors"
    | "scheduled_recall"
    | "known_decay";
}

export interface PracticePlanCandidate {
  type: string;
  status: string;
  seenCount: number;
  errorCount: number;
}

const LADDER: EvidenceAssistance[] = [
  "none",
  "intent",
  "keyword",
  "sentence_starter",
  "model",
];

function ladderIndex(assistance: EvidenceAssistance): number {
  if (assistance === "replay") return LADDER.indexOf("keyword");
  if (assistance === "copy") return LADDER.indexOf("model");
  const index = LADDER.indexOf(assistance);
  return index < 0 ? 0 : index;
}

export function fadeAssistance(
  assistance: EvidenceAssistance,
): EvidenceAssistance {
  return LADDER[Math.max(0, ladderIndex(assistance) - 1)];
}

export function strengthenAssistance(
  assistance: EvidenceAssistance,
): EvidenceAssistance {
  return LADDER[Math.min(LADDER.length - 1, ladderIndex(assistance) + 1)];
}

function defaultAssistance(item: PracticePlanCandidate): EvidenceAssistance {
  if (item.seenCount === 0) return "keyword";
  if (item.status === "struggling") return "keyword";
  if (item.status === "known") return "none";
  return "intent";
}

function nextAssistance(
  item: PracticePlanCandidate,
  latestEvidence?: EvidenceContext | null,
): EvidenceAssistance {
  const fallback = defaultAssistance(item);
  if (!latestEvidence) return fallback;
  if (
    latestEvidence.outcome === "correct" ||
    latestEvidence.outcome === "self_repaired"
  ) {
    return fadeAssistance(latestEvidence.assistance);
  }
  if (
    latestEvidence.outcome === "error" ||
    latestEvidence.outcome === "partial"
  ) {
    return strengthenAssistance(
      latestEvidence.assistance === "none"
        ? fallback
        : latestEvidence.assistance,
    );
  }
  return fallback;
}

function contextStrategy(
  item: PracticePlanCandidate,
  stage: RetrievalStage,
): ContextStrategy {
  if (item.type === "grammar" || item.type === "error_pattern")
    return "contrast";
  if (item.type === "expression_gap") return "new_scenario";
  if (stage === "transfer") return "cross_topic";
  return "practical_scenario";
}

export function buildPracticePlan(
  item: PracticePlanCandidate,
  latestEvidence?: EvidenceContext | null,
): PracticePlan {
  const retrievalStage: RetrievalStage =
    item.status === "known"
      ? "transfer"
      : item.status === "struggling" || item.seenCount < 2
        ? "cued"
        : "free";
  const reason: PracticePlan["reason"] =
    item.status === "known"
      ? "known_decay"
      : item.seenCount === 0
        ? "needs_first_retrieval"
        : item.status === "struggling" ||
            item.errorCount / Math.max(item.seenCount, 1) > 0.4
          ? "repeated_errors"
          : "scheduled_recall";
  return {
    retrievalStage,
    assistance: nextAssistance(item, latestEvidence),
    contextStrategy: contextStrategy(item, retrievalStage),
    reason,
  };
}
