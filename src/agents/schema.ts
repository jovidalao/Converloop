import { z } from "zod";
import {
  GAP_KEY_ITEM_TYPE_VALUES,
  MASTERY_TYPE_VALUES,
  MASTERY_UPDATE_SIGNAL_VALUES,
} from "../db/mastery-values";
import { toJsonSchema } from "./json-schema";

// LLM only observes; code does bookkeeping. This schema only validates observations.
export const IssueCategory = z.enum([
  "grammar",
  "word_choice",
  "collocation",
  "spelling",
  "punctuation",
  "register",
  "naturalness",
]);

// expression_gap = a situation/intent the learner "wanted to express but couldn't say" (native language / mixed input).
export const MasteryType = z.enum(MASTERY_TYPE_VALUES);
const GapKeyItemType = z.enum(GAP_KEY_ITEM_TYPE_VALUES);

export const Issue = z.object({
  category: IssueCategory,
  span_original: z.string(),
  span_corrected: z.string(),
  explanation: z.string(),
  severity: z.enum(["minor", "moderate", "major"]),
  mastery_key: z.string(),
  mastery_label: z.string(),
  mastery_type: MasteryType,
});
export type Issue = z.infer<typeof Issue>;

export const MasteryUpdate = z.object({
  key: z.string(),
  label: z.string(),
  type: MasteryType,
  signal: z.enum(MASTERY_UPDATE_SIGNAL_VALUES),
  evidence: z.string().optional(),
});
export type MasteryUpdate = z.infer<typeof MasteryUpdate>;

// "Expression gap" produced by native-language/mixed input: no target-language
// original to diff against, so we explain the sentence-building approach instead.
export const GapKeyItem = z.object({
  text: z.string(), // target-language word / collocation / sentence pattern
  gloss: z.string(), // native-language gloss
  mastery_key: z.string(),
  mastery_label: z.string(),
  mastery_type: GapKeyItemType, // vocab | collocation | grammar
});
export type GapKeyItem = z.infer<typeof GapKeyItem>;

export const ExpressionGap = z.object({
  mastery_key: z.string(), // stable key for this situation/intent, e.g. "gap:decline_request_politely"
  mastery_label: z.string(), // human-readable label: e.g. "politely declining a request"
  original: z.string(), // user's original sentence (native/mixed) — the most important practice record
  target_expression: z.string(), // idiomatic full target-language sentence
  template: z.string().optional(), // reusable sentence template, e.g. "I'd rather not ___, but ___"
  explanation: z.string(), // explanation: the thinking behind how to build this sentence (in native language)
  key_items: z.array(GapKeyItem), // key words / sentence patterns used
  usage_note: z.string().optional(), // when and how to reuse it (in native language)
});
export type ExpressionGap = z.infer<typeof ExpressionGap>;

// Core correction shape, without expression_gap. Used as the provider schema for the common case —
// pure target-language input, where a gap can never apply — so the hot path stays shallow. Deeply
// nested schemas are what make models double-encode/truncate nested fields; keeping this flat raises
// first-pass structured-output success.
export const TutorAnalysisCore = z.object({
  is_correct: z.boolean(),
  corrected: z.string(),
  natural: z.string(),
  issues: z.array(Issue),
  mastery_updates: z.array(MasteryUpdate),
  // One short native-language praise line quoting something the user did notably
  // well (idiomatic collocation, a tracked weak/review item used correctly,
  // natural register). null when nothing stands out — never invented for
  // ordinary sentences, never set on an incorrect message (code backstops this).
  highlight: z.string().nullable().optional(),
});

export const TutorAnalysis = TutorAnalysisCore.extend({
  // Must be null for pure target-language input; filled when native or mixed input (mixed can coexist with issues).
  expression_gap: ExpressionGap.nullable(),
});
export type TutorAnalysis = z.infer<typeof TutorAnalysis>;

// Fast visible correction: no mastery keys, no memory updates. This is the
// latency-sensitive UI pass; the full TutorAnalysis still runs in the background
// for stable mastery bookkeeping.
export const QuickIssue = z.object({
  category: IssueCategory,
  span_original: z.string(),
  span_corrected: z.string(),
  explanation: z.string(),
  severity: z.enum(["minor", "moderate", "major"]),
});
export type QuickIssue = z.infer<typeof QuickIssue>;

export const QuickGapKeyItem = z.object({
  text: z.string(),
  gloss: z.string(),
});
export type QuickGapKeyItem = z.infer<typeof QuickGapKeyItem>;

export const QuickExpressionGap = z.object({
  original: z.string(),
  target_expression: z.string(),
  template: z.string().optional(),
  explanation: z.string(),
  key_items: z.array(QuickGapKeyItem).optional().default([]),
  usage_note: z.string().optional(),
});
export type QuickExpressionGap = z.infer<typeof QuickExpressionGap>;

export const QuickTutorCorrectionCore = z.object({
  is_correct: z.boolean(),
  corrected: z.string(),
  natural: z.string(),
  issues: z.array(QuickIssue),
  highlight: z.string().nullable().optional(),
});
export type QuickTutorCorrectionCore = z.infer<typeof QuickTutorCorrectionCore>;

export const QuickTutorCorrection = QuickTutorCorrectionCore.extend({
  expression_gap: QuickExpressionGap.nullable(),
});
export type QuickTutorCorrection = z.infer<typeof QuickTutorCorrection>;

// Background memory keying: the fast correction already produced the visible
// corrected/natural/issue text. This pass only attaches stable mastery keys and
// emits discrete memory observations, so it stays much smaller than TutorAnalysis.
export const MemoryIssueKey = z.object({
  issue_index: z.number().int().min(0),
  mastery_key: z.string(),
  mastery_label: z.string(),
  mastery_type: MasteryType,
});
export type MemoryIssueKey = z.infer<typeof MemoryIssueKey>;

export const MemoryGapKeyItem = z.object({
  item_index: z.number().int().min(0),
  mastery_key: z.string(),
  mastery_label: z.string(),
  mastery_type: GapKeyItemType,
});
export type MemoryGapKeyItem = z.infer<typeof MemoryGapKeyItem>;

export const MemoryExpressionGapKeying = z.object({
  mastery_key: z.string(),
  mastery_label: z.string(),
  key_items: z.array(MemoryGapKeyItem).optional().default([]),
});
export type MemoryExpressionGapKeying = z.infer<
  typeof MemoryExpressionGapKeying
>;

export const TutorMemoryKeyingCore = z.object({
  issue_keys: z.array(MemoryIssueKey).default([]),
  mastery_updates: z.array(MasteryUpdate).default([]),
});
export type TutorMemoryKeyingCore = z.infer<typeof TutorMemoryKeyingCore>;

export const TutorMemoryKeying = TutorMemoryKeyingCore.extend({
  expression_gap: MemoryExpressionGapKeying.nullable(),
});
export type TutorMemoryKeying = z.infer<typeof TutorMemoryKeying>;

// JSON schema for provider structured output: inline refs, strip $schema, so OpenAI-compatible
// endpoints can consume it directly. includeGap=false sends the shallow core schema for turns that
// cannot have an expression gap; parsing still validates against the full TutorAnalysis (a missing
// expression_gap normalizes to null), so the response side is unaffected.
export function tutorJsonSchema(includeGap = true): {
  name: string;
  schema: Record<string, unknown>;
} {
  return toJsonSchema(
    "TutorAnalysis",
    includeGap ? TutorAnalysis : TutorAnalysisCore,
  );
}

export function quickTutorJsonSchema(includeGap = true): {
  name: string;
  schema: Record<string, unknown>;
} {
  return toJsonSchema(
    "QuickTutorCorrection",
    includeGap ? QuickTutorCorrection : QuickTutorCorrectionCore,
  );
}

export function tutorMemoryJsonSchema(includeGap = true): {
  name: string;
  schema: Record<string, unknown>;
} {
  return toJsonSchema(
    "TutorMemoryKeying",
    includeGap ? TutorMemoryKeying : TutorMemoryKeyingCore,
  );
}
