import {
  isTemporaryTutorKey,
  normalizeKey,
  TEMPORARY_TUTOR_KEY_PREFIX,
} from "../db/mastery-logic";
import { logDebug, logError } from "../lib/log";
import { recordTutorOutcome } from "../lib/tutor-stats";
import type {
  ChatMessage,
  FinishReason,
  GenerateOptions,
  ModelProvider,
} from "../providers/types";
import { appendUserInstructions } from "./custom-instructions";
import {
  extractJsonText,
  formatZodError,
  normalizeTutorPayload,
  parseLLMJson,
} from "./parse-llm-json";
import {
  type Issue,
  QuickTutorCorrection,
  QuickTutorCorrectionCore,
  quickTutorJsonSchema,
  TutorAnalysis,
  TutorMemoryKeying,
  TutorMemoryKeyingCore,
  type TutorMemoryKeying as TutorMemoryKeyingValue,
  tutorJsonSchema,
  tutorMemoryJsonSchema,
} from "./schema";

// Rows from the SQLite weak-items table fed to the tutor (provided by mastery queries).
export interface WeakItem {
  label: string;
  key: string;
  type: string;
  status: string;
  example?: string | null;
  notes?: string | null;
}

export interface MasteryKeyHint {
  label: string;
  key: string;
  type: string;
  status: string;
}

export interface TutorContext {
  nativeLanguage: string;
  targetLanguage: string;
  level: string;
  experiencePreferences: string; // experience preferences explicitly configured by the user on the settings page
  ignoreCapitalizationIssues: boolean;
  ignorePunctuationIssues: boolean;
  weakList: WeakItem[];
  keyHints?: MasteryKeyHint[];
  history: string; // last few conversation turns, plain text
  previousPartnerReply?: string; // the AI line the user's latest message is responding to, when available
  userInput: string;
  customInstructions?: string; // additional instructions appended by the user in the agent library
  /** Dictation drill: the exact target sentence. When set, grading is a comparison to this standard answer
   *  (missed/misheard words, spelling) rather than free-form conversation correction. */
  standardAnswer?: string;
}

export interface AnalyzeResult {
  analysis: TutorAnalysis | null;
  /** When structured JSON fails, the natural-language correction from the fallback prompt (shown directly, not recorded in mastery). */
  proseFeedback?: string;
  /** Development diagnostic: reason for structured/repair failure and raw preview. */
  diagnostic?: string;
  error?: string;
}

type TutorParseFailureKind = "empty" | "invalid_json" | "schema";

interface TutorParseFailure {
  kind: TutorParseFailureKind;
  message: string;
}

type TutorParseResult =
  | { analysis: TutorAnalysis; error?: never }
  | { analysis: null; error: TutorParseFailure };

function oneLine(s: string, max?: number): string {
  const clean = s.replace(/\s+/g, " ").trim();
  return max && clean.length > max ? `${clean.slice(0, max)}...` : clean;
}

function formatWeakList(items: WeakItem[]): string {
  if (items.length === 0) return "(none yet)";
  return items
    .map((w) => {
      const details = [
        w.example ? `example="${oneLine(w.example, 120)}"` : null,
        w.notes ? `note="${oneLine(w.notes, 120)}"` : null,
      ].filter(Boolean);
      return `- [${w.type}] ${w.label} (${w.key}) — status=${w.status}${
        details.length ? `; ${details.join("; ")}` : ""
      }`;
    })
    .join("\n");
}

function formatKeyHints(items: MasteryKeyHint[] | undefined): string {
  if (!items || items.length === 0) return "(none yet)";
  return items
    .map((w) => `- [${w.type}/${w.status}] ${w.label} (${w.key})`)
    .join("\n");
}

// Dictation grading: the learner listened to one sentence and typed what they heard. We KNOW the correct sentence
// (the standard answer), so correction is a direct comparison — what they missed or misheard — not a free-form
// conversational correction. Output is the same TutorAnalysis shape so the UI renders identically.
// Each missed/misheard word gets its own "listening:<word>" mastery key: an isolated listening dimension that never
// mixes with production keys (code excludes the prefix from production queries) but lets the next dictation session
// weave the words back in for re-exposure.
function dictationRulesPrompt(ctx: TutorContext): string {
  return `You are a precise dictation grader for a ${ctx.nativeLanguage} speaker
learning ${ctx.targetLanguage} at ${ctx.level} level. The learner just LISTENED to ONE
${ctx.targetLanguage} sentence and TYPED what they heard. You are given the EXACT sentence that was
spoken — the standard answer. Grade their transcription ONLY by comparing it to that standard answer.
Do NOT "improve" the sentence, suggest alternatives, or judge it as a conversational reply — there is
exactly one correct target.

RULES
- "corrected" = the standard answer, verbatim. "natural" = the same standard answer (no alternatives).
- For each place the transcription differs from the standard answer (a missed word, a misheard/wrong
  word, a spelling slip, wrong or missing word order), emit ONE issue:
  - span_original = what the learner typed at that spot (or the surrounding words where something is missing),
  - span_corrected = the standard answer's wording there,
  - category = the closest of spelling | word_choice | grammar | punctuation,
  - severity by how much it changes the meaning,
  - explanation IN ${ctx.nativeLanguage}: what they misheard or missed, plus a quick listening tip.
  - mastery_key = "listening:" + the single most content-bearing ${ctx.targetLanguage} word they missed or
    misheard at that spot, lowercased (e.g. "listening:receipt"). mastery_label = that word verbatim;
    mastery_type="vocab". These keys live in an isolated listening dimension — never reuse production
    keys from any weak list for them.
- Apply the learner experience preferences below: if they opt out of capitalization or punctuation, do NOT
  flag differences that are ONLY capitalization/punctuation.
- If the transcription matches the standard answer (ignoring any opted-out capitalization/punctuation):
  is_correct=true, issues=[].
- ALWAYS set mastery_updates=[], expression_gap=null, and highlight=null.

OUTPUT CONTRACT
- Return exactly ONE JSON object. No markdown fences, no prose, no reasoning.
- Always include: is_correct, corrected, natural, issues, mastery_updates, expression_gap.
- Use [] for empty arrays and expression_gap:null. Do not include keys outside the schema.`;
}

// includeGap toggles the expression-gap (native/mixed input) half of the prompt;
// omit it for pure target-language turns so it matches the shallow core schema.
function tutorRulesPrompt(ctx: TutorContext, includeGap: boolean): string {
  return `You are a precise language tutor analyzing a single message from a
${ctx.nativeLanguage} speaker learning ${ctx.targetLanguage} at ${ctx.level} level. You give
structured feedback only — a separate conversation agent handles the chat.
${
  includeGap
    ? `
The user is supposed to write in ${ctx.targetLanguage}, but sometimes falls back to
${ctx.nativeLanguage} (fully or mixed) because they don't know how to say something.
Handle the two cases differently.

A) ERRORS — the user DID produce ${ctx.targetLanguage} but got it wrong.`
    : `
ERRORS — the user produced ${ctx.targetLanguage}; correct only real errors.`
}
- Correct only real errors. Do NOT rewrite acceptable stylistic choices. If
  something is grammatical but unnatural, use severity="minor",
  category="naturalness" — don't treat it as an error.
- Apply the learner experience preferences below. They may ask you to ignore
  transcription/formatting artifacts — capitalization, spacing, hyphenation, or
  punctuation — which are common with voice/dictation input. For any such
  category they opt out of, do NOT create issues or mastery_updates for
  differences that are ONLY that (e.g. "well known" vs "well-known", a missing or
  extra space, a lowercase sentence start, a missing comma). You may still
  normalize those details in "corrected"/"natural" when another real issue is
  present.
- For each error give the smallest wrong span, its fix, and a short explanation
  IN ${ctx.nativeLanguage}.
- If "corrected" changes the user's original message beyond ignored
  formatting/transcription artifacts, issues[] MUST contain at least one issue
  explaining the substantive change. Never set is_correct=false with issues=[]${
    includeGap
      ? `
  unless expression_gap explains the missing native/mixed-language part.`
      : "."
  }
- Use a consistent lowercase snake_case mastery_key per recurring problem type
  (e.g. "grammar:article_usage"). Same problem ⇒ same key, every time. Reuse the
  keys already present in the weak list below whenever they apply.
- Before inventing a new mastery_key, check the recent mastery key hints below.
  If one is the same underlying problem, use that exact key even if the current
  wording is different.
- If the message is fully correct: is_correct=true, issues=[].
- "natural" = a more idiomatic rendering of the user's message (may equal
  "corrected"). Generate it with the same context policy as the input-box reply
  hint: use PARTNER'S LATEST MESSAGE to infer what the learner is trying to
  answer, then make "natural" flow as a natural response to that specific AI
  line (right register, connectives, and references to what the partner just
  said) — not just a sentence fixed in isolation. When a more idiomatic or
  context-fitting alternative exists, make "natural" a distinct alternative;
  copy "corrected" only when it is already the most natural phrasing.${
    includeGap
      ? `

B) EXPRESSION GAP — the message is wholly or partly in ${ctx.nativeLanguage}, or the
   user explicitly signals they don't know how to say something. Do NOT use
   expression_gap for a message that is already composed in ${ctx.targetLanguage}
   but is awkward, unclear, or grammatically wrong; handle that under ERRORS.
   Do NOT grammar-correct
   ${ctx.nativeLanguage}; instead TEACH how to build the sentence. Set "expression_gap"
   (leave it null otherwise) with:
   - original: the user's message verbatim (the thing they couldn't say).
   - target_expression: the full idiomatic ${ctx.targetLanguage} sentence they wanted.
   - template: a reusable ${ctx.targetLanguage} pattern with ___ slots when the
     expression can be generalized.
   - explanation: IN ${ctx.nativeLanguage}, the THINKING for building this sentence —
     which sentence patterns/structures to use and why, how the pieces fit.
   - key_items: 1–3 key words/collocations/structures, each with a ${ctx.nativeLanguage}
     gloss and a stable mastery_key (type vocab|collocation|grammar).
   - usage_note (optional): when/how to reuse it, IN ${ctx.nativeLanguage}.
   - mastery_key: a stable key for this situation/intent, prefixed "gap:"
     (e.g. "gap:decline_request_politely"); mastery_label: human-readable in
     ${ctx.nativeLanguage}.
   MIXED input: still fill issues[] for the ${ctx.targetLanguage} part AND expression_gap
   for the ${ctx.nativeLanguage} part. is_correct concerns only the ${ctx.targetLanguage} part.`
      : ""
  }

HIGHLIGHT (positive feedback)
- "highlight": ONLY when the message is fully correct (is_correct=true, no
  issues, no expression gap) AND the user produced something genuinely notable —
  an idiomatic collocation, a weak-list / key-hint item used correctly and
  unaided, natural register for the moment — set ONE short sentence IN
  ${ctx.nativeLanguage} that quotes the exact ${ctx.targetLanguage} span and says
  why it works. Specific praise builds momentum; generic praise erodes trust.
- If nothing stands out, or the message has any issue, set highlight to null.
  An ordinary correct sentence gets null, not a compliment.

BOOKKEEPING (mastery_updates)
- Do NOT list the user's errors here (they come from issues) and do NOT list
  expression_gap key_items here (handled separately). Look ONLY at the latest
  user message, not previous turns or the partner's reply. Only:
  - "correct": the user correctly used something ALREADY TRACKED — reuse the
    exact key from the weak list or the recent mastery key hints below. Do NOT
    invent new keys for things they simply got right; untracked correct usage
    is not an observation.
    This INCLUDES "gap:" items: if the user now produces, in ${ctx.targetLanguage}
    and unaided, an expression matching a "gap:" key in the weak list, emit a
    "correct" update with that exact key and type "expression_gap". That is the
    only way an expression gap graduates out of "struggling".
  - "introduced": a new word/structure YOU introduced in feedback.

Never output counts, scores, or confidence — only discrete observations.

OUTPUT CONTRACT
- Return exactly ONE JSON object. No markdown fences, no prose, no reasoning.
- Always include these top-level keys: is_correct, corrected, natural, issues,
  mastery_updates, highlight${includeGap ? ", expression_gap" : ""}.
- Use [] for empty arrays and highlight:null when nothing stands out.${includeGap ? " Use expression_gap:null when there is no expression gap." : ""}
- Do not include keys outside the schema.`;
}

// The system prompt is split into stable-first system messages so providers can prefix-cache it
// (Anthropic puts a cache breakpoint on every block except the last; see providers/anthropic.ts):
//   1. stable grading rules (config-only; two variants, with/without the expression-gap half)
//   2. slow-changing learner preferences (change when the profile is edited/maintained)
//   3. per-turn weak list + key hints (re-ranked against each input)
function systemMessages(ctx: TutorContext, includeGap: boolean): ChatMessage[] {
  const preferencesBlock = `=== LEARNER EXPERIENCE PREFERENCES ===
${ctx.experiencePreferences || "(none)"}`;
  if (ctx.standardAnswer) {
    return [
      {
        role: "system",
        content: dictationRulesPrompt(ctx),
      },
      {
        role: "system",
        content: appendUserInstructions(
          preferencesBlock,
          ctx.customInstructions,
        ),
      },
    ];
  }
  const dataBlock = `=== KNOWN WEAK POINTS (reuse these mastery_key values) ===
${formatWeakList(ctx.weakList)}

=== RECENT MASTERY KEY HINTS (reuse instead of making duplicates) ===
${formatKeyHints(ctx.keyHints)}`;
  return [
    { role: "system", content: tutorRulesPrompt(ctx, includeGap) },
    { role: "system", content: preferencesBlock },
    {
      role: "system",
      content: appendUserInstructions(dataBlock, ctx.customInstructions),
    },
  ];
}

function userPrompt(ctx: TutorContext): string {
  if (ctx.standardAnswer) {
    return `=== STANDARD ANSWER (the exact sentence that was spoken) ===
${ctx.standardAnswer}

=== LEARNER'S TRANSCRIPTION TO GRADE ===
${ctx.userInput}`;
  }
  return `=== RECENT CONVERSATION ===
${ctx.history || "(none)"}

=== PARTNER'S LATEST MESSAGE (context for "natural") ===
${ctx.previousPartnerReply?.trim() || "(none)"}

=== USER MESSAGE TO ANALYZE ===
${ctx.userInput}`;
}

function quickTutorRulesPrompt(ctx: TutorContext, includeGap: boolean): string {
  if (ctx.standardAnswer) {
    return `You are a fast dictation correction tutor for a ${ctx.nativeLanguage} speaker learning ${ctx.targetLanguage} at ${ctx.level} level.

The learner typed what they heard. Compare ONLY against the exact standard answer.

Return compact JSON only.
Rules:
- corrected = the standard answer verbatim.
- natural = the standard answer verbatim.
- issues[] lists only meaningful differences between the transcription and the standard answer.
- Explain briefly in ${ctx.nativeLanguage}.
- Do not output mastery keys, memory signals, scores, or extra fields.`;
  }

  return `You are a fast correction tutor for a ${ctx.nativeLanguage} speaker learning ${ctx.targetLanguage} at ${ctx.level} level.

Analyze only the latest user message. A different background pass handles long-term learning memory.

Rules:
- Correct real language problems only; do not rewrite acceptable choices.
- corrected = the corrected version of the user's message.
- natural = a more idiomatic version that fits the partner's latest message. It may equal corrected.
- issues[] uses the smallest wrong span, its fix, and a brief explanation in ${ctx.nativeLanguage}.
- If fully correct: is_correct=true, issues=[].
- highlight: only for a fully correct sentence with one genuinely notable phrase; otherwise null.
${
  includeGap
    ? `- If the learner falls back to ${ctx.nativeLanguage} or asks how to say something, fill expression_gap with the target expression, reusable template when useful, explanation, key_items, and usage_note.`
    : "- Do not output expression_gap for this target-language sentence."
}
- Do not output mastery keys, memory signals, counts, scores, or hidden settings.`;
}

function quickSystemMessages(
  ctx: TutorContext,
  includeGap: boolean,
): ChatMessage[] {
  return [
    { role: "system", content: quickTutorRulesPrompt(ctx, includeGap) },
    {
      role: "system",
      content: `=== LEARNER EXPERIENCE PREFERENCES ===
${ctx.experiencePreferences || "(none)"}`,
    },
  ];
}

function masteryTypeForQuickIssue(
  category: Issue["category"],
): Issue["mastery_type"] {
  if (category === "grammar") return "grammar";
  if (category === "collocation") return "collocation";
  if (category === "word_choice") return "vocab";
  return "error_pattern";
}

function temporaryTutorKey(suffix: string): string {
  return normalizeKey(`${TEMPORARY_TUTOR_KEY_PREFIX}${suffix}`);
}

function normalizeQuickHighlight(
  value: string | null | undefined,
): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (/^(none|null|n\/a|无|沒有|没有)$/i.test(text)) return null;
  return text;
}

function quickCorrectionToAnalysis(
  value: QuickTutorCorrection | QuickTutorCorrectionCore,
  ctx: TutorContext,
  includeGap: boolean,
): TutorAnalysis {
  const issues: Issue[] = value.issues.map((issue, index) => ({
    ...issue,
    mastery_key: temporaryTutorKey(`${issue.category}_${index + 1}`),
    mastery_label: issue.category.replace(/_/g, " "),
    mastery_type: masteryTypeForQuickIssue(issue.category),
  }));
  const rawGap =
    includeGap && "expression_gap" in value ? value.expression_gap : null;
  const expression_gap = rawGap
    ? {
        ...rawGap,
        original: rawGap.original || ctx.userInput,
        mastery_key: temporaryTutorKey("expression_gap"),
        mastery_label: "expression gap",
        key_items: rawGap.key_items.map((item, index) => ({
          ...item,
          mastery_key: temporaryTutorKey(`gap_item_${index + 1}`),
          mastery_label: item.text,
          mastery_type: "vocab" as const,
        })),
      }
    : null;
  return finalizeTutorAnalysis(
    applyCorrectionPreferences(
      {
        is_correct: value.is_correct,
        corrected: value.corrected,
        natural: value.natural,
        issues,
        mastery_updates: [],
        highlight: normalizeQuickHighlight(value.highlight),
        expression_gap,
      },
      ctx,
    ),
    ctx,
  );
}

function parseQuickTutorRaw(
  raw: string,
  ctx: TutorContext,
  includeGap: boolean,
): TutorParseResult {
  const parsedJson = parseLLMJson(raw);
  if (!parsedJson.ok) {
    return {
      analysis: null,
      error: { kind: parsedJson.kind, message: parsedJson.error },
    };
  }
  const schema = includeGap ? QuickTutorCorrection : QuickTutorCorrectionCore;
  const validated = schema.safeParse(parsedJson.value);
  if (!validated.success) {
    return {
      analysis: null,
      error: {
        kind: "schema",
        message: `Quick correction validation failed: ${formatZodError(validated.error)}`,
      },
    };
  }
  return {
    analysis: quickCorrectionToAnalysis(validated.data, ctx, includeGap),
  };
}

// Scan one JSON value starting at `start`, returning the index just past its end
// (string after closing quote; object/array after the matching close brace/bracket;
// bare token after its last alnum/dot/+-/e char). Returns -1 when the value is
// incomplete (truncated mid-string or with unbalanced containers) — the caller then
// treats that field as not-yet-available, so progressive partials stay conservative.
function scanJsonValue(text: string, start: number): number {
  const n = text.length;
  let i = start;
  while (
    i < n &&
    (text[i] === " " ||
      text[i] === "\t" ||
      text[i] === "\n" ||
      text[i] === "\r")
  )
    i++;
  if (i >= n) return -1;
  const ch = text[i];
  if (ch === '"') {
    i++;
    while (i < n) {
      if (text[i] === "\\") {
        i += 2;
        continue;
      }
      if (text[i] === '"') return i + 1;
      i++;
    }
    return -1; // unterminated string
  }
  if (ch === "{" || ch === "[") {
    let depth = 0;
    let inStr = false;
    let esc = false;
    while (i < n) {
      const c = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        i++;
        continue;
      }
      if (c === '"') {
        inStr = true;
        i++;
        continue;
      }
      if (c === "{" || c === "[") {
        depth++;
        i++;
        continue;
      }
      if (c === "}" || c === "]") {
        depth--;
        i++;
        if (depth === 0) return i;
        continue;
      }
      i++;
    }
    return -1; // unbalanced
  }
  // boolean / null / number: read the bare token run.
  const tokenStart = i;
  while (i < n && /[A-Za-z0-9.\-+]/.test(text[i])) i++;
  return i > tokenStart ? i : -1;
}

// Walk the root object and collect every top-level key whose value is already complete,
// mapping key → raw value substring (JSON-parseable). Incomplete values are omitted, so a
// partial buffer never yields a half-parsed field — progressive emissions are always coherent.
function collectCompleteTopLevelFields(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const n = text.length;
  let i = 0;
  while (i < n && text[i] !== "{") i++;
  if (i >= n) return out;
  i++; // enter root object
  while (i < n) {
    while (i < n && /[\s,]/.test(text[i])) i++;
    if (i >= n || text[i] === "}") break;
    if (text[i] !== '"') break; // not a key — malformed/garbage; stop
    // Read the key string.
    let j = i + 1;
    while (j < n) {
      if (text[j] === "\\") {
        j += 2;
        continue;
      }
      if (text[j] === '"') break;
      j++;
    }
    if (j >= n) break; // key truncated
    let key = "";
    try {
      key = JSON.parse(text.slice(i, j + 1)) as string;
    } catch {
      break;
    }
    i = j + 1;
    while (i < n && /\s/.test(text[i])) i++;
    if (i >= n || text[i] !== ":") break;
    i++;
    const valueStart = i;
    const valueEnd = scanJsonValue(text, valueStart);
    if (valueEnd === -1) break; // value incomplete — stop (later fields can't be complete yet)
    try {
      out[key] = JSON.stringify(JSON.parse(text.slice(valueStart, valueEnd)));
    } catch {
      break;
    }
    i = valueEnd;
  }
  return out;
}

// Best-effort progressive parse of an in-flight quick-correction JSON buffer. Returns a
// displayable TutorAnalysis as soon as the `corrected` sentence is fully present, refining
// to include `issues` once that array is complete. Returns null until then (no partial emit),
// so the caller simply waits for more deltas. The strict `parseQuickTutorRaw` remains the
// source of truth once the stream finishes; this only drives early display.
function parsePartialQuickTutorRaw(
  raw: string,
  ctx: TutorContext,
  includeGap: boolean,
): TutorAnalysis | null {
  const strict = parseQuickTutorRaw(raw, ctx, includeGap);
  if (strict.analysis) return strict.analysis;
  const text = extractJsonText(raw);
  if (!text.startsWith("{")) return null;
  const fields = collectCompleteTopLevelFields(text);
  const correctedRaw = fields.corrected;
  if (correctedRaw === undefined) return null; // need at least the corrected sentence
  let corrected = "";
  try {
    corrected = JSON.parse(correctedRaw) as string;
  } catch {
    return null;
  }
  if (!corrected) return null;
  let natural = corrected;
  if (fields.natural !== undefined) {
    try {
      natural = (JSON.parse(fields.natural) as string) || corrected;
    } catch {
      // keep natural = corrected
    }
  }
  let isCorrect = issuesCompleteFallback(fields);
  if (fields.is_correct !== undefined) {
    try {
      isCorrect = JSON.parse(fields.is_correct) === true;
    } catch {
      // keep fallback
    }
  }
  let highlight: string | null = null;
  if (fields.highlight !== undefined) {
    try {
      const h = JSON.parse(fields.highlight);
      highlight = typeof h === "string" ? h : null;
    } catch {
      // keep null
    }
  }
  let issues: unknown[] = [];
  if (fields.issues !== undefined) {
    try {
      const arr = JSON.parse(fields.issues);
      if (Array.isArray(arr)) issues = arr;
    } catch {
      // keep []
    }
  }
  const partial: Record<string, unknown> = {
    is_correct: isCorrect,
    corrected,
    natural,
    issues,
    highlight,
  };
  if (includeGap) partial.expression_gap = null;
  const schema = includeGap ? QuickTutorCorrection : QuickTutorCorrectionCore;
  const validated = schema.safeParse(partial);
  if (!validated.success) return null;
  return quickCorrectionToAnalysis(validated.data, ctx, includeGap);
}

function issuesCompleteFallback(fields: Record<string, string>): boolean {
  // Before is_correct arrives, infer from whether the issues array is complete and empty.
  if (fields.is_correct !== undefined) return true;
  if (fields.issues === undefined) return true; // unknown → don't claim errors
  try {
    return (JSON.parse(fields.issues) as unknown[]).length === 0;
  } catch {
    return true;
  }
}

async function requestQuickTutorRaw(
  provider: ModelProvider,
  messages: ChatMessage[],
  includeGap: boolean,
  ctx: TutorContext,
  onPartial?: (analysis: TutorAnalysis) => void,
): Promise<TutorRawResult> {
  let finish: FinishReason | undefined;
  let acc = "";
  let lastSignature = "";
  const onDelta = (delta: string) => {
    if (!onPartial) return;
    acc += delta;
    const partial = parsePartialQuickTutorRaw(acc, ctx, includeGap);
    if (!partial) return;
    // Dedupe: only emit when something visible changed (corrected/natural/issues count/highlight),
    // so we don't re-render the bubble on every token.
    const signature = `${partial.is_correct}|${partial.corrected}|${partial.natural}|${partial.issues.length}|${partial.highlight ?? ""}`;
    if (signature === lastSignature) return;
    lastSignature = signature;
    onPartial(partial);
  };
  const raw = await provider.stream(
    {
      messages,
      temperature: 0,
      maxTokens: includeGap ? 2048 : 1200,
      jsonSchema: quickTutorJsonSchema(includeGap),
      meta: { label: "tutor_fast" },
      onFinish: (reason) => {
        finish = reason;
      },
    },
    onDelta,
  );
  return { raw, finish };
}

export async function quickAnalyze(
  provider: ModelProvider,
  ctx: TutorContext,
  onPartial?: (analysis: TutorAnalysis) => void,
): Promise<AnalyzeResult> {
  const includeGap = !ctx.standardAnswer && likelyContainsNativeFallback(ctx);
  const messages: ChatMessage[] = [
    ...quickSystemMessages(ctx, includeGap),
    { role: "user", content: userPrompt(ctx) },
  ];
  try {
    const result = await requestQuickTutorRaw(
      provider,
      messages,
      includeGap,
      ctx,
      onPartial,
    );
    const parsed = parseQuickTutorRaw(result.raw, ctx, includeGap);
    if (parsed.analysis) return parsed;
    logDebug(
      "tutor",
      `Fast correction parse failed: ${parsed.error.kind}: ${parsed.error.message}`,
    );
    return {
      analysis: null,
      diagnostic: `Fast correction failed: ${parsed.error.kind}: ${parsed.error.message}`,
    };
  } catch (e) {
    logDebug(
      "tutor",
      `Fast correction request failed: ${e instanceof Error ? e.message : String(e)}`,
    );
    return {
      analysis: null,
      diagnostic: `Fast correction request failed: ${
        e instanceof Error ? e.message : String(e)
      }`,
    };
  }
}

function memoryRulesPrompt(ctx: TutorContext, includeGap: boolean): string {
  const dictationRules = ctx.standardAnswer
    ? `\nDICTATION MODE
- The learner typed what they heard. The visible issues already mark the differences from the standard answer.
- For each visible issue, assign a stable key of the form "listening:<word>" where <word> is the single most content-bearing ${ctx.targetLanguage} word that was missed or misheard, lowercased.
- Use mastery_type="vocab" for dictation issue keys.
- Do not emit mastery_updates for dictation; code derives correct listening evidence from the standard answer.`
    : "";
  return `You are the background memory-keying tutor for a language-learning app.

The visible correction has already been generated and may already be shown to the learner.
Your job is ONLY to attach stable mastery keys and discrete memory observations.
Do not rewrite, re-correct, translate, or improve the visible correction text.
${dictationRules}

RULES
- Return compact JSON only.
- issue_keys: one entry for each visible issue that should become long-term error evidence.
  Use issue_index from the visible issue list, starting at 0.
- Reuse exact keys from KNOWN WEAK POINTS or RECENT MASTERY KEY HINTS whenever they describe the same underlying problem.
- If no existing key applies, create a stable lowercase key with a useful prefix such as grammar:, vocab:, collocation:, spelling:, punctuation:, naturalness:, register:, or error_pattern:.
- mastery_updates: look only at the latest user message. Emit "correct" only for already tracked keys shown below. Emit "introduced" only for new language introduced by the visible correction itself.
- Never output counts, scores, provider settings, hidden settings, or prose explanations outside JSON.${
    includeGap
      ? `
- expression_gap: the visible correction contains an expression gap. Assign a stable gap: key for the situation, plus stable keys for each visible key_item by item_index.`
      : `
- Do not output expression_gap for this turn.`
  }

OUTPUT CONTRACT
- Return exactly one JSON object.
- Always include issue_keys and mastery_updates.
- Do not include corrected, natural, issues, highlight, explanations, or the user's message as top-level fields.`;
}

function memorySystemMessages(
  ctx: TutorContext,
  includeGap: boolean,
): ChatMessage[] {
  const dataBlock = `=== KNOWN WEAK POINTS (reuse these mastery_key values) ===
${formatWeakList(ctx.weakList)}

=== RECENT MASTERY KEY HINTS (reuse instead of making duplicates) ===
${formatKeyHints(ctx.keyHints)}`;
  return [
    { role: "system", content: memoryRulesPrompt(ctx, includeGap) },
    {
      role: "system",
      content: appendUserInstructions(dataBlock, ctx.customInstructions),
    },
  ];
}

function formatVisibleCorrectionForMemory(analysis: TutorAnalysis): string {
  const issueLines =
    analysis.issues.length === 0
      ? "(none)"
      : analysis.issues
          .map(
            (issue, index) =>
              `${index}. [${issue.category}/${issue.severity}] "${oneLine(
                issue.span_original,
                120,
              )}" -> "${oneLine(issue.span_corrected, 120)}"; ${oneLine(
                issue.explanation,
                180,
              )}`,
          )
          .join("\n");
  const gap = analysis.expression_gap;
  const gapBlock = gap
    ? `\n\nExpression gap:
- original: ${oneLine(gap.original, 220)}
- target_expression: ${oneLine(gap.target_expression, 220)}
- key_items:
${
  gap.key_items.length === 0
    ? "  (none)"
    : gap.key_items
        .map(
          (item, index) =>
            `  ${index}. ${oneLine(item.text, 80)} = ${oneLine(
              item.gloss,
              120,
            )}`,
        )
        .join("\n")
}`
    : "";
  return `is_correct: ${analysis.is_correct}
corrected: ${oneLine(analysis.corrected, 260)}
natural: ${oneLine(analysis.natural, 260)}
highlight: ${analysis.highlight ? oneLine(analysis.highlight, 180) : "(none)"}

Visible issues:
${issueLines}${gapBlock}`;
}

function memoryUserPrompt(ctx: TutorContext, visible: TutorAnalysis): string {
  const source = ctx.standardAnswer
    ? `=== STANDARD ANSWER ===
${ctx.standardAnswer}

=== LEARNER TRANSCRIPTION ===
${ctx.userInput}`
    : `=== RECENT CONVERSATION ===
${ctx.history || "(none)"}

=== PARTNER'S LATEST MESSAGE ===
${ctx.previousPartnerReply?.trim() || "(none)"}

=== USER MESSAGE ===
${ctx.userInput}`;
  return `=== LANGUAGES ===
Native: ${ctx.nativeLanguage}
Target: ${ctx.targetLanguage}
Level: ${ctx.level}

${source}

=== VISIBLE CORRECTION TO KEY ===
${formatVisibleCorrectionForMemory(visible)}`;
}

function parseMemoryTutorRaw(
  raw: string,
  includeGap: boolean,
):
  | { value: TutorMemoryKeyingValue; error?: never }
  | {
      value: null;
      error: TutorParseFailure;
    } {
  const parsedJson = parseLLMJson(raw);
  if (!parsedJson.ok) {
    return {
      value: null,
      error: { kind: parsedJson.kind, message: parsedJson.error },
    };
  }
  const schema = includeGap ? TutorMemoryKeying : TutorMemoryKeyingCore;
  const validated = schema.safeParse(parsedJson.value);
  if (!validated.success) {
    return {
      value: null,
      error: {
        kind: "schema",
        message: `Memory keying validation failed: ${formatZodError(validated.error)}`,
      },
    };
  }
  return {
    value: includeGap
      ? (validated.data as TutorMemoryKeyingValue)
      : { ...validated.data, expression_gap: null },
  };
}

function requestMemoryTutorRaw(
  provider: ModelProvider,
  messages: ChatMessage[],
  includeGap: boolean,
): Promise<string> {
  return provider.generate({
    messages,
    temperature: 0,
    maxTokens: 3072,
    jsonSchema: tutorMemoryJsonSchema(includeGap),
    meta: { label: "tutor_memory" },
  });
}

function hasMemoryKeyingWork(
  visible: TutorAnalysis,
  ctx: TutorContext,
): boolean {
  if (visible.issues.length > 0 || visible.expression_gap) return true;
  return ctx.weakList.length > 0 || (ctx.keyHints?.length ?? 0) > 0;
}

function indexedByIssue(
  value: TutorMemoryKeyingValue,
): Map<number, TutorMemoryKeyingValue["issue_keys"][number]> {
  const out = new Map<number, TutorMemoryKeyingValue["issue_keys"][number]>();
  for (const item of value.issue_keys) {
    const key = normalizeKey(item.mastery_key);
    if (!key || out.has(item.issue_index)) continue;
    out.set(item.issue_index, { ...item, mastery_key: key });
  }
  return out;
}

function indexedByGapItem(
  value: TutorMemoryKeyingValue["expression_gap"],
): Map<
  number,
  NonNullable<TutorMemoryKeyingValue["expression_gap"]>["key_items"][number]
> {
  const out = new Map<
    number,
    NonNullable<TutorMemoryKeyingValue["expression_gap"]>["key_items"][number]
  >();
  if (!value) return out;
  for (const item of value.key_items ?? []) {
    const key = normalizeKey(item.mastery_key);
    if (!key || out.has(item.item_index)) continue;
    out.set(item.item_index, { ...item, mastery_key: key });
  }
  return out;
}

function applyMemoryKeying(
  visible: TutorAnalysis,
  keying: TutorMemoryKeyingValue,
  ctx: TutorContext,
): TutorAnalysis {
  const issueKeys = indexedByIssue(keying);
  const issues = visible.issues.map((issue, index) => {
    const keyed = issueKeys.get(index);
    return keyed
      ? {
          ...issue,
          mastery_key: keyed.mastery_key,
          mastery_label: keyed.mastery_label,
          mastery_type: keyed.mastery_type,
        }
      : issue;
  });

  let expression_gap = visible.expression_gap;
  if (expression_gap && keying.expression_gap) {
    const gapItemKeys = indexedByGapItem(keying.expression_gap);
    expression_gap = {
      ...expression_gap,
      mastery_key: normalizeKey(keying.expression_gap.mastery_key),
      mastery_label: keying.expression_gap.mastery_label,
      key_items: expression_gap.key_items.map((item, index) => {
        const keyed = gapItemKeys.get(index);
        return keyed
          ? {
              ...item,
              mastery_key: keyed.mastery_key,
              mastery_label: keyed.mastery_label,
              mastery_type: keyed.mastery_type,
            }
          : item;
      }),
    };
  }

  const mastery_updates = keying.mastery_updates
    .map((update) => ({ ...update, key: normalizeKey(update.key) }))
    .filter((update) => update.key && !isTemporaryTutorKey(update.key));

  return finalizeTutorAnalysis(
    {
      ...visible,
      issues,
      mastery_updates,
      expression_gap,
    },
    ctx,
  );
}

function temporaryMemoryKeys(analysis: TutorAnalysis): string[] {
  const keys: string[] = [];
  for (const [index, issue] of analysis.issues.entries()) {
    if (isTemporaryTutorKey(issue.mastery_key)) {
      keys.push(`issues[${index}].mastery_key`);
    }
  }
  const gap = analysis.expression_gap;
  if (gap) {
    if (isTemporaryTutorKey(gap.mastery_key)) {
      keys.push("expression_gap.mastery_key");
    }
    for (const [index, item] of gap.key_items.entries()) {
      if (isTemporaryTutorKey(item.mastery_key)) {
        keys.push(`expression_gap.key_items[${index}].mastery_key`);
      }
    }
  }
  return keys;
}

export async function analyzeMemory(
  provider: ModelProvider,
  ctx: TutorContext,
  visible: TutorAnalysis,
): Promise<AnalyzeResult> {
  if (!hasMemoryKeyingWork(visible, ctx)) {
    return { analysis: finalizeTutorAnalysis(visible, ctx) };
  }
  const includeGap = !!visible.expression_gap;
  const messages: ChatMessage[] = [
    ...memorySystemMessages(ctx, includeGap),
    { role: "user", content: memoryUserPrompt(ctx, visible) },
  ];
  try {
    const raw = await requestMemoryTutorRaw(provider, messages, includeGap);
    const parsed = parseMemoryTutorRaw(raw, includeGap);
    if (!parsed.value) {
      return {
        analysis: null,
        diagnostic: `Memory keying failed: ${parsed.error.kind}: ${parsed.error.message}`,
      };
    }
    const analysis = applyMemoryKeying(visible, parsed.value, ctx);
    const missing = temporaryMemoryKeys(analysis);
    if (missing.length > 0) {
      return {
        analysis: null,
        diagnostic: `Memory keying incomplete: ${missing.join(", ")}`,
      };
    }
    return { analysis };
  } catch (e) {
    return {
      analysis: null,
      diagnostic: `Memory keying request failed: ${
        e instanceof Error ? e.message : String(e)
      }`,
    };
  }
}

// Fallback: does not rely on JSON schema; fixed plain-text format for direct UI rendering.
function proseSystemPrompt(ctx: TutorContext): string {
  const dictationNote = ctx.standardAnswer
    ? `\nThis is a DICTATION drill: the user typed what they heard. The STANDARD ANSWER (the exact sentence
spoken) is given in the user message. Grade their transcription ONLY by comparing it to that standard
answer — 改正句 is the standard answer verbatim, 更地道 is "同改正句", and 问题列表 lists what they missed or
misheard.\n`
    : "";
  const base = `You are a precise language tutor. A separate agent handles chat;
you only analyze the user's latest message in ${ctx.targetLanguage}.
${dictationNote}
Reply in ${ctx.nativeLanguage} using EXACTLY this plain-text template (no JSON, no markdown code fences, no reasoning):

【总评】正确
或
【总评】有误

【改正句】<full corrected sentence, or repeat the user sentence if fully correct>
【更地道】<more idiomatic version, or "同改正句" if same>

【问题列表】
- （轻微|中等|严重）<类别>：<原片段> → <改正>；<简短说明>
(If no errors, write one line: - 无)

Rules:
- Only flag real errors; stylistic preference → 轻微 + 自然度.
- Apply these learner experience preferences:
${ctx.experiencePreferences || "(none)"}
- Do not invent JSON or schema fields.
- Output only the filled template, nothing else.

=== KNOWN WEAK POINTS ===
${formatWeakList(ctx.weakList)}

=== RECENT MASTERY KEY HINTS ===
${formatKeyHints(ctx.keyHints)}`;
  return appendUserInstructions(base, ctx.customInstructions);
}

function normalizeIgnoredText(
  text: string,
  ctx: Pick<
    TutorContext,
    "ignoreCapitalizationIssues" | "ignorePunctuationIssues"
  >,
): string {
  let normalized = text.normalize("NFKC");
  if (ctx.ignorePunctuationIssues) {
    normalized = normalized.replace(/[^\p{L}\p{N}\s]/gu, "");
  }
  if (ctx.ignoreCapitalizationIssues) {
    normalized = normalized.toLocaleLowerCase();
  }
  return normalized.replace(/\s+/g, " ").trim();
}

function shouldIgnoreIssue(
  issue: Issue,
  ctx: Pick<
    TutorContext,
    "ignoreCapitalizationIssues" | "ignorePunctuationIssues"
  >,
): boolean {
  if (ctx.ignorePunctuationIssues && issue.category === "punctuation") {
    return true;
  }
  if (!ctx.ignoreCapitalizationIssues && !ctx.ignorePunctuationIssues) {
    return false;
  }
  return (
    normalizeIgnoredText(issue.span_original, ctx) ===
    normalizeIgnoredText(issue.span_corrected, ctx)
  );
}

function applyCorrectionPreferences(
  analysis: TutorAnalysis,
  ctx: Pick<
    TutorContext,
    "ignoreCapitalizationIssues" | "ignorePunctuationIssues"
  >,
): TutorAnalysis {
  const issues = analysis.issues.filter(
    (issue) => !shouldIgnoreIssue(issue, ctx),
  );
  if (issues.length === analysis.issues.length) return analysis;
  return {
    ...analysis,
    is_correct: issues.length === 0 ? true : analysis.is_correct,
    issues,
  };
}

type ScriptName = "latin" | "han" | "kana" | "hangul" | "cyrillic";

const SCRIPT_PATTERNS: Record<ScriptName, string> = {
  latin: "\\p{Script=Latin}",
  han: "\\p{Script=Han}",
  kana: "[\\p{Script=Hiragana}\\p{Script=Katakana}]",
  hangul: "\\p{Script=Hangul}",
  cyrillic: "\\p{Script=Cyrillic}",
};

function scriptsForLanguage(language: string): ScriptName[] | null {
  const l = language.toLocaleLowerCase();
  if (/(chinese|mandarin|中文|汉语|漢語)/i.test(l)) return ["han"];
  if (/(japanese|日本|日语|日語)/i.test(l)) return ["kana", "han"];
  if (/(korean|한국|韩语|韓語|朝鲜语)/i.test(l)) return ["hangul"];
  if (/(russian|русский|俄语|俄語)/i.test(l)) return ["cyrillic"];
  if (
    /(english|spanish|french|german|portuguese|italian|英语|英語|西班牙|法语|法語|德语|德語|葡萄牙|意大利)/i.test(
      l,
    )
  )
    return ["latin"];
  return null;
}

function scriptsOverlap(a: ScriptName[], b: ScriptName[]): boolean {
  return a.some((script) => b.includes(script));
}

function countScripts(text: string, scripts: ScriptName[]): number {
  return scripts.reduce((sum, script) => {
    const re = new RegExp(SCRIPT_PATTERNS[script], "gu");
    return sum + (text.match(re)?.length ?? 0);
  }, 0);
}

function hasExplicitGapCue(text: string): boolean {
  return /(\bhow (do|can|would) i say\b|\bhow to (say|express)\b|\bwhat'?s the word for\b|\bi don'?t know how to say\b|怎么说|如何表达|不会说|不知道.*说|用.+怎么说)/iu.test(
    text,
  );
}

function likelyContainsNativeFallback(ctx: TutorContext): boolean {
  if (hasExplicitGapCue(ctx.userInput)) return true;
  const nativeScripts = scriptsForLanguage(ctx.nativeLanguage);
  const targetScripts = scriptsForLanguage(ctx.targetLanguage);
  if (!nativeScripts || !targetScripts) return true;
  if (scriptsOverlap(nativeScripts, targetScripts)) return true;
  return countScripts(ctx.userInput, nativeScripts) > 0;
}

function textDiffersAfterPreferences(
  a: string | undefined,
  b: string | undefined,
  ctx: Pick<
    TutorContext,
    "ignoreCapitalizationIssues" | "ignorePunctuationIssues"
  >,
): boolean {
  const left = normalizeIgnoredText(a ?? "", ctx);
  const right = normalizeIgnoredText(b ?? "", ctx);
  return !!left && !!right && left !== right;
}

function sanitizeExpressionGap(
  analysis: TutorAnalysis,
  ctx: TutorContext,
): TutorAnalysis {
  const gap = analysis.expression_gap;
  if (!gap || likelyContainsNativeFallback(ctx)) return analysis;

  const target = gap.target_expression?.trim();
  const user = ctx.userInput.trim();
  const corrected = analysis.corrected?.trim();
  const natural = analysis.natural?.trim();
  const correctedLooksOriginal =
    !corrected || !textDiffersAfterPreferences(corrected, user, ctx);
  const naturalLooksOriginal =
    !natural || !textDiffersAfterPreferences(natural, user, ctx);
  const nextCorrected =
    correctedLooksOriginal && target ? target : analysis.corrected;
  const nextNatural =
    naturalLooksOriginal && target ? target : analysis.natural;
  const hasCorrection =
    analysis.issues.length > 0 ||
    textDiffersAfterPreferences(nextCorrected, user, ctx);

  logDebug(
    "tutor",
    "Tutor emitted expression_gap for a message without native-language script; treating it as target-language correction",
  );
  return {
    ...analysis,
    is_correct: hasCorrection ? false : analysis.is_correct,
    corrected: nextCorrected,
    natural: nextNatural,
    expression_gap: null,
  };
}

function contractViolation(
  analysis: TutorAnalysis,
  ctx: TutorContext,
): string | null {
  if (analysis.expression_gap) return null;
  if (
    !analysis.is_correct &&
    analysis.issues.length === 0 &&
    textDiffersAfterPreferences(analysis.corrected, ctx.userInput, ctx)
  ) {
    return "corrected differs from the user input, but issues[] is empty";
  }
  return null;
}

function neutralizeUnsafeMasteryUpdates(
  analysis: TutorAnalysis,
  ctx: TutorContext,
): TutorAnalysis {
  return contractViolation(analysis, ctx)
    ? { ...analysis, mastery_updates: [] }
    : analysis;
}

// "correct" is evidence for items the system already tracks. The model occasionally invents
// new keys to praise something the user simply got right; those would seed noise items that
// drift to "known" without ever being a real weakness. Code-side backstop for the prompt rule:
// keep only correct updates whose key appears in the weak list / key hints shown to the model.
// "introduced" may still create new keys — surfacing new material is its purpose.
function dropUntrackedCorrects(
  analysis: TutorAnalysis,
  ctx: TutorContext,
): TutorAnalysis {
  const tracked = new Set([
    ...ctx.weakList.map((w) => normalizeKey(w.key)),
    ...(ctx.keyHints ?? []).map((h) => normalizeKey(h.key)),
  ]);
  const updates = analysis.mastery_updates.filter(
    (u) => u.signal !== "correct" || tracked.has(normalizeKey(u.key)),
  );
  if (updates.length === analysis.mastery_updates.length) return analysis;
  return { ...analysis, mastery_updates: updates };
}

// Backstop for the prompt rule: praise belongs only on a fully correct turn (no
// issues, no gap) and on conversation turns, never on drills (those grade against
// a fixed standard answer). A stray highlight elsewhere is dropped, not shown.
function dropMisplacedHighlight(
  analysis: TutorAnalysis,
  ctx: TutorContext,
): TutorAnalysis {
  if (!analysis.highlight?.trim()) return analysis;
  const misplaced =
    !analysis.is_correct ||
    analysis.issues.length > 0 ||
    !!analysis.expression_gap ||
    !!ctx.standardAnswer;
  return misplaced ? { ...analysis, highlight: null } : analysis;
}

function finalizeTutorAnalysis(
  analysis: TutorAnalysis,
  ctx: TutorContext,
): TutorAnalysis {
  return dropMisplacedHighlight(
    dropUntrackedCorrects(sanitizeExpressionGap(analysis, ctx), ctx),
    ctx,
  );
}

function parseTutorRaw(raw: string, ctx: TutorContext): TutorParseResult {
  const parsedJson = parseLLMJson(raw);
  if (!parsedJson.ok) {
    return {
      analysis: null,
      error: { kind: parsedJson.kind, message: parsedJson.error },
    };
  }

  const normalized = normalizeTutorPayload(parsedJson.value);
  const validated = TutorAnalysis.safeParse(normalized);
  if (validated.success) {
    return {
      analysis: finalizeTutorAnalysis(
        applyCorrectionPreferences(validated.data, ctx),
        ctx,
      ),
    };
  }

  return {
    analysis: null,
    error: {
      kind: "schema",
      message: `JSON field validation failed: ${formatZodError(validated.error)}`,
    },
  };
}

const TUTOR_MAX_OUTPUT_TOKENS = 32768;
// Reasoning models can spend the whole budget thinking before emitting any answer, and regular
// models can still cut a verbose TutorAnalysis mid-JSON. Retry once with a larger cap.
const TUTOR_RETRY_MAX_OUTPUT_TOKENS = 65536;

interface TutorRawResult {
  raw: string;
  /** Provider finish reason for the (final) attempt; surfaced in diagnostics. */
  finish?: FinishReason;
}

// Single generate call that captures the provider finish reason and, when the model hits the
// output cap, retries once with a larger token budget. A length finish can leave either empty
// content (reasoning consumed the budget) or partial JSON (visible answer was cut mid-object).
async function generateTutorRaw(
  provider: ModelProvider,
  opts: Omit<GenerateOptions, "onFinish" | "maxTokens">,
): Promise<TutorRawResult> {
  let finish: FinishReason | undefined;
  const run = (maxTokens: number) => {
    finish = undefined;
    return provider.generate({
      ...opts,
      maxTokens,
      onFinish: (reason) => {
        finish = reason;
      },
    });
  };
  let raw = await run(TUTOR_MAX_OUTPUT_TOKENS);
  if (finish?.kind === "length") {
    logDebug(
      "tutor",
      "Tutor output hit the token limit (finish_reason length); retrying with a larger token budget",
    );
    raw = await run(TUTOR_RETRY_MAX_OUTPUT_TOKENS);
  }
  return { raw, finish };
}

function fallbackMessages(
  messages: ChatMessage[],
  schema: ReturnType<typeof tutorJsonSchema>,
): ChatMessage[] {
  const reminder = `Respond with ONE JSON object only (no markdown, no reasoning). It MUST match this schema:\n${JSON.stringify(schema.schema)}`;
  // Append to the LAST system message: the earlier system blocks are the stable cached prefix
  // (see systemMessages), and the reminder belongs with the per-request tail anyway.
  let lastSystem = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "system") {
      lastSystem = i;
      break;
    }
  }
  if (lastSystem === -1)
    return [{ role: "system", content: reminder }, ...messages];
  return messages.map((m, index) =>
    index === lastSystem ? { ...m, content: `${m.content}\n\n${reminder}` } : m,
  );
}

async function requestStructuredTutorRaw(
  provider: ModelProvider,
  messages: ChatMessage[],
  includeGap: boolean,
): Promise<TutorRawResult> {
  const schema = tutorJsonSchema(includeGap);

  // Tier 1: native json_schema structured output.
  try {
    const result = await generateTutorRaw(provider, {
      messages,
      temperature: 0,
      jsonSchema: schema,
      meta: { label: "tutor" },
    });
    if (result.raw.trim()) return result;
    logDebug(
      "tutor",
      "json_schema mode returned empty content, trying json_object fallback",
    );
  } catch (e) {
    logDebug(
      "tutor",
      `json_schema mode request failed, trying json_object fallback: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  // Tier 2: json_object mode with the schema carried in the prompt (endpoints without json_schema support).
  try {
    const result = await generateTutorRaw(provider, {
      messages: fallbackMessages(messages, schema),
      temperature: 0,
      jsonObject: true,
      meta: { label: "tutor_json_object" },
    });
    if (result.raw.trim()) return result;
    logDebug(
      "tutor",
      "json_object mode returned empty content, trying plain-text JSON fallback",
    );
  } catch (e) {
    logDebug(
      "tutor",
      `json_object mode request failed, trying plain-text JSON fallback: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  // Tier 3: plain text, no response_format. Some endpoints (reasoning models, lax OpenAI-compatible proxies)
  // emit empty content whenever response_format is set but answer correctly in plain text — recover the JSON here.
  return generateTutorRaw(provider, {
    messages: fallbackMessages(messages, schema),
    temperature: 0,
    meta: { label: "tutor_plaintext" },
  });
}

async function requestRepairedTutorRaw(
  provider: ModelProvider,
  ctx: TutorContext,
  badOutput: string,
  parseError: string,
  includeGap: boolean,
): Promise<TutorRawResult> {
  const schema = tutorJsonSchema(includeGap);
  const messages: ChatMessage[] = [
    {
      role: "system",
      content: `You repair a failed TutorAnalysis response for a language-learning app.

Return exactly ONE valid JSON object only. No markdown, no prose, no reasoning.
It MUST match this schema:
${JSON.stringify(schema.schema)}

If the previous output is unusable, re-analyze the source message directly.${
        ctx.standardAnswer
          ? `\nThis is a DICTATION drill: grade the transcription by comparing it to the standard answer below.
corrected = the standard answer verbatim; natural = the same; issues = what was missed or misheard.`
          : includeGap
            ? `\nFor normal ${ctx.targetLanguage} input, set expression_gap:null.`
            : ""
      }
Use [] for empty mastery_updates.`,
    },
    {
      role: "user",
      content: `=== PARSE ERROR ===
${parseError}

=== PREVIOUS INVALID OUTPUT ===
${badOutput.slice(0, 6000)}

=== KNOWN WEAK POINTS ===
${formatWeakList(ctx.weakList)}

=== RECENT MASTERY KEY HINTS ===
${formatKeyHints(ctx.keyHints)}

=== LEARNER EXPERIENCE PREFERENCES ===
${ctx.experiencePreferences || "(none)"}

${
  ctx.standardAnswer
    ? `=== STANDARD ANSWER (the exact sentence that was spoken) ===
${ctx.standardAnswer}

=== LEARNER'S TRANSCRIPTION TO GRADE ===
${ctx.userInput}`
    : `=== RECENT CONVERSATION ===
${ctx.history || "(none)"}

=== PARTNER'S LATEST MESSAGE (context for "natural") ===
${ctx.previousPartnerReply?.trim() || "(none)"}

=== USER MESSAGE TO ANALYZE ===
${ctx.userInput}`
}`,
    },
  ];
  return generateTutorRaw(provider, {
    messages,
    temperature: 0,
    jsonSchema: schema,
    meta: { label: "tutor_repair" },
  });
}

async function requestProseFeedback(
  provider: ModelProvider,
  ctx: TutorContext,
): Promise<TutorRawResult> {
  const messages: ChatMessage[] = [
    { role: "system", content: proseSystemPrompt(ctx) },
    { role: "user", content: userPrompt(ctx) },
  ];
  return generateTutorRaw(provider, {
    messages,
    temperature: 0.2,
    meta: { label: "tutor_prose" },
  });
}

function stripModelFences(text: string): string {
  const t = text.trim();
  const fenced = t.match(/^```(?:\w+)?\s*\n?([\s\S]*?)\n?```\s*$/);
  return fenced ? fenced[1].trim() : t;
}

function parseFailureText(error: TutorParseFailure): string {
  return `${error.kind}: ${error.message}`;
}

function rawPreview(raw: string, max = 1200): string {
  const clean = raw.trim();
  if (!clean) return "(empty)";
  return clean.length > max ? `${clean.slice(0, max)}\n…[truncated]` : clean;
}

function formatTutorDiagnostic(
  attempts: {
    label: string;
    failure: string;
    raw?: string;
    finish?: string;
  }[],
): string {
  const lines = [
    "Structured correction degraded to plain text; mastery not written this turn.",
    "Development diagnostics:",
  ];
  for (const [i, attempt] of attempts.entries()) {
    lines.push(`${i + 1}. ${attempt.label}: ${attempt.failure}`);
    if (attempt.finish) lines.push(`finish reason: ${attempt.finish}`);
    if (attempt.raw !== undefined) {
      lines.push("raw preview:");
      lines.push(rawPreview(attempt.raw));
    }
  }
  return lines.join("\n");
}

// Structured analysis; automatically falls back to the plain-text prompt on JSON failure and displays it directly, without exposing parse errors to the user.
export async function analyze(
  provider: ModelProvider,
  ctx: TutorContext,
): Promise<AnalyzeResult> {
  // Pure target-language turns can never carry an expression gap, so we send the shallow core
  // schema/prompt; only native, mixed, or dictation turns need the full nested schema. Mirrors
  // sanitizeExpressionGap, which strips any gap the model emits when this is false.
  const includeGap =
    Boolean(ctx.standardAnswer) || likelyContainsNativeFallback(ctx);
  const messages: ChatMessage[] = [
    ...systemMessages(ctx, includeGap),
    { role: "user", content: userPrompt(ctx) },
  ];
  try {
    const diagnosticAttempts: {
      label: string;
      failure: string;
      raw?: string;
      finish?: string;
    }[] = [];
    const structuredResult = await requestStructuredTutorRaw(
      provider,
      messages,
      includeGap,
    );
    const structured = parseTutorRaw(structuredResult.raw, ctx);
    if (structured.analysis) {
      const violation = contractViolation(structured.analysis, ctx);
      if (violation) {
        diagnosticAttempts.push({
          label: "initial json_schema",
          failure: `contract: ${violation}`,
          raw: structuredResult.raw,
          finish: structuredResult.finish?.raw,
        });
        logDebug(
          "tutor",
          `Tutor structured response violated contract, trying JSON repair: ${violation} raw: ${structuredResult.raw.slice(0, 400)}`,
        );
        try {
          const repairedResult = await requestRepairedTutorRaw(
            provider,
            ctx,
            structuredResult.raw,
            `Contract violation: ${violation}. Re-analyze the latest user message and include issues[] for every substantive corrected change.`,
            includeGap,
          );
          const repaired = parseTutorRaw(repairedResult.raw, ctx);
          if (repaired.analysis) {
            const repairViolation = contractViolation(repaired.analysis, ctx);
            if (!repairViolation) {
              recordTutorOutcome("structured");
              return repaired;
            }
            diagnosticAttempts.push({
              label: "repair json_schema",
              failure: `contract: ${repairViolation}`,
              raw: repairedResult.raw,
              finish: repairedResult.finish?.raw,
            });
            logDebug(
              "tutor",
              `Tutor JSON repair still violated contract; returning correction without mastery updates: ${repairViolation}`,
            );
            recordTutorOutcome("structured");
            return {
              analysis: neutralizeUnsafeMasteryUpdates(repaired.analysis, ctx),
              diagnostic: formatTutorDiagnostic(diagnosticAttempts),
            };
          }
          diagnosticAttempts.push({
            label: "repair json_schema",
            failure: parseFailureText(repaired.error),
            raw: repairedResult.raw,
            finish: repairedResult.finish?.raw,
          });
        } catch (e) {
          diagnosticAttempts.push({
            label: "repair json_schema",
            failure: `request_failed: ${
              e instanceof Error ? e.message : String(e)
            }`,
          });
          logDebug(
            "tutor",
            `Tutor JSON repair request failed after contract violation; returning correction without mastery updates: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
        recordTutorOutcome("structured");
        return {
          analysis: neutralizeUnsafeMasteryUpdates(structured.analysis, ctx),
          diagnostic: formatTutorDiagnostic(diagnosticAttempts),
        };
      }
      recordTutorOutcome("structured");
      return structured;
    }
    diagnosticAttempts.push({
      label: "initial json_schema",
      failure: parseFailureText(structured.error),
      raw: structuredResult.raw,
      finish: structuredResult.finish?.raw,
    });

    logDebug(
      "tutor",
      `Tutor structured parse failed, enabling plain-text fallback: ${parseFailureText(structured.error)} raw: ${structuredResult.raw.slice(0, 400)}`,
    );

    try {
      const repairedResult = await requestRepairedTutorRaw(
        provider,
        ctx,
        structuredResult.raw,
        parseFailureText(structured.error),
        includeGap,
      );
      const repaired = parseTutorRaw(repairedResult.raw, ctx);
      if (repaired.analysis) {
        const repairViolation = contractViolation(repaired.analysis, ctx);
        if (repairViolation) {
          diagnosticAttempts.push({
            label: "repair json_schema",
            failure: `contract: ${repairViolation}`,
            raw: repairedResult.raw,
            finish: repairedResult.finish?.raw,
          });
          logDebug(
            "tutor",
            `Tutor JSON repair violated contract; returning correction without mastery updates: ${repairViolation}`,
          );
          recordTutorOutcome("structured");
          return {
            analysis: neutralizeUnsafeMasteryUpdates(repaired.analysis, ctx),
            diagnostic: formatTutorDiagnostic(diagnosticAttempts),
          };
        }
        recordTutorOutcome("structured");
        return repaired;
      }
      diagnosticAttempts.push({
        label: "repair json_schema",
        failure: parseFailureText(repaired.error),
        raw: repairedResult.raw,
        finish: repairedResult.finish?.raw,
      });
      logDebug(
        "tutor",
        `Tutor JSON repair still failed, enabling plain-text fallback: ${parseFailureText(repaired.error)} raw: ${repairedResult.raw.slice(0, 400)}`,
      );
    } catch (e) {
      diagnosticAttempts.push({
        label: "repair json_schema",
        failure: `request_failed: ${e instanceof Error ? e.message : String(e)}`,
      });
      logDebug(
        "tutor",
        `Tutor JSON repair request failed, enabling plain-text fallback: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    const proseResult = await requestProseFeedback(provider, ctx);
    const proseFeedback = stripModelFences(proseResult.raw);
    if (proseFeedback.trim()) {
      recordTutorOutcome("prose"); // correction shown, but not recorded in mastery this turn
      // The diagnostic is developer info; it must not ride along in `error`, which the UI
      // renders to the learner. Callers surface it behind a collapsed details toggle.
      const diagnostic = formatTutorDiagnostic(diagnosticAttempts);
      return { analysis: null, proseFeedback, diagnostic };
    }

    recordTutorOutcome("failed");
    const diagnostic = formatTutorDiagnostic([
      ...diagnosticAttempts,
      {
        label: "prose fallback",
        failure: "empty_output",
        raw: proseResult.raw,
        finish: proseResult.finish?.raw,
      },
    ]);
    return {
      analysis: null,
      diagnostic,
      error:
        "Correction failed to generate content, please retry or check model settings.",
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logError("tutor", "Tutor request failed", e);
    recordTutorOutcome("failed");
    return { analysis: null, error: `API request failed: ${msg}` };
  }
}
