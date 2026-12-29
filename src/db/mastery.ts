import { and, asc, desc, eq, inArray, like, notLike, sql } from "drizzle-orm";
import type { TutorAnalysis } from "../agents/schema";
import type { WeakItem } from "../agents/tutor";
import { languageToBcp47, segmentWords } from "../lib/language";
import { buildPracticePlan, type PracticePlan } from "../lib/practice-plan";
import { db } from "./client";
import {
  applyEvidenceSignal,
  conversationStatus,
  deriveSignals,
  type EvidenceContextInput,
  effectiveMasteryStatus,
  evidenceContextFromPayload,
  evidenceOutcomeForSignal,
  foldMasteryAccounting,
  foldRetentionModel,
  type MasteryStatus,
  type MasteryType,
  normalizeKey,
  rankReviewDue,
  type Signal,
  signalCountsAsRetrieval,
  statusFromCounts,
} from "./mastery-logic";
import {
  ensureLegacyMasteryLanguageScope,
  masteryEventInScope,
  masteryEventKeyInScope,
  masteryItemInScope,
  masteryItemKeyInScope,
  normalizeMasteryLanguageScope,
} from "./mastery-scope";
import {
  type MasteryEvent as MasteryEventRow,
  type MasteryItem,
  masteryEvent,
  masteryItem,
  turn,
} from "./schema";

function signalPayloadJson(sig: Signal): string | null {
  if (sig.payload == null && !sig.evidenceContext) return null;
  const payload =
    sig.payload &&
    typeof sig.payload === "object" &&
    !Array.isArray(sig.payload)
      ? { ...sig.payload }
      : sig.payload == null
        ? {}
        : { raw: sig.payload };
  if (sig.evidenceContext) {
    Object.assign(payload, { evidence_context: sig.evidenceContext });
  }
  return JSON.stringify(payload);
}

const effectiveStatusSql = sql<MasteryStatus>`coalesce(${masteryItem.statusOverride}, ${masteryItem.status})`;

function effectiveStatus(
  item: Pick<MasteryItem, "status" | "statusOverride">,
): MasteryStatus {
  return effectiveMasteryStatus(item.status, item.statusOverride);
}

type MasteryEventSource = "tutor" | "review" | "manual";

// Listening-dimension keys ("listening:<word>", written by dictation grading) live in an isolated dimension:
// they are real memory, but they are LISTENING evidence, not production evidence. Every production-facing query
// (weak list, review candidates, scaffolds, key hints, maintainer input) excludes them — only dictation sessions
// read them back (getListeningFocus). The legacy "dictation:*" aggregate is excluded for the same reason.
const LISTENING_KEY_PREFIX = "listening:";

function excludeListeningKeys(scope: string) {
  return and(
    masteryItemInScope(scope),
    notLike(masteryItem.key, `${LISTENING_KEY_PREFIX}%`),
    notLike(masteryItem.key, "dictation:%"),
  );
}

async function activeMasteryScope(targetLanguage?: string): Promise<string> {
  return ensureLegacyMasteryLanguageScope(targetLanguage);
}

export function isListeningKey(key: string): boolean {
  return normalizeKey(key).startsWith(LISTENING_KEY_PREFIX);
}

// Keys from the isolated listening dimension and legacy dictation aggregate.
// Turn analyses carry them, but they are not production "memory" — Learning
// Data's mastery list skips them, matching the SQL-side excludeListeningKeys.
export function isIsolatedDrillKey(key: string): boolean {
  const k = normalizeKey(key);
  return k.startsWith(LISTENING_KEY_PREFIX) || k.startsWith("dictation:");
}

async function withConversation(
  signals: Signal[],
  turnId?: string,
): Promise<Signal[]> {
  if (!turnId || !signals.length) return signals;
  const [row] = await db
    .select({ id: turn.conversationId })
    .from(turn)
    .where(eq(turn.id, turnId))
    .limit(1);
  if (!row?.id) return signals;
  return signals.map((sig) =>
    isIsolatedDrillKey(sig.key)
      ? sig
      : {
          ...sig,
          payload: {
            ...JSON.parse(signalPayloadJson(sig) ?? "{}"),
            practiceConversationId: row.id,
          },
        },
  );
}

async function insertMasteryEvent(
  sig: Signal,
  now: number,
  scope: string,
  turnId?: string,
  source: MasteryEventSource = "tutor",
): Promise<void> {
  await db.insert(masteryEvent).values({
    id: crypto.randomUUID(),
    createdAt: now,
    turnId: turnId ?? null,
    targetLanguage: scope,
    key: sig.key,
    label: sig.label,
    type: sig.type,
    kind: sig.kind,
    source,
    evidence: sig.example ?? null,
    note: sig.note ?? null,
    payloadJson: signalPayloadJson(sig),
  });
}

// Upsert by mastery_key and run applySignal. Counts/status are entirely managed by code.
async function upsertSignal(
  sig: Signal,
  now: number,
  scope: string,
): Promise<void> {
  const [existing] = await db
    .select()
    .from(masteryItem)
    .where(masteryItemKeyInScope(scope, sig.key))
    .limit(1);

  // An active retrieval (correct/error/gap) resets the forgetting clock; passive exposure (introduced)
  // updates lastSeenAt but leaves lastRetrievedAt, so re-showing an item doesn't fake a recall.
  const retrieved = signalCountsAsRetrieval(sig.kind, sig.evidenceContext);

  if (existing) {
    const next = applyEvidenceSignal(
      { seenCount: existing.seenCount, errorCount: existing.errorCount },
      sig.kind,
      sig.evidenceContext,
      now,
    );
    if (!isIsolatedDrillKey(sig.key)) {
      const prior = await db
        .select({
          createdAt: masteryEvent.createdAt,
          kind: masteryEvent.kind,
          source: masteryEvent.source,
          payloadJson: masteryEvent.payloadJson,
        })
        .from(masteryEvent)
        .where(masteryEventKeyInScope(scope, sig.key))
        .orderBy(asc(masteryEvent.createdAt));
      next.status =
        conversationStatus(
          [
            ...prior,
            {
              createdAt: now,
              kind: sig.kind,
              source: "tutor",
              payloadJson: signalPayloadJson(sig),
            },
          ],
          prior.length ? undefined : existing.status,
        ) ?? next.status;
    }
    await db
      .update(masteryItem)
      .set({
        label: sig.label,
        seenCount: next.seenCount,
        errorCount: next.errorCount,
        status: next.status,
        lastSeenAt: now,
        lastRetrievedAt: retrieved ? now : existing.lastRetrievedAt,
        example: sig.example ?? existing.example,
        // notes is a user-editable field (especially the idiomatic phrasing for expression gaps).
        // Once it has content, don't overwrite it with a new signal — that would erase the user's manual edits; only fill it when empty.
        notes: existing.notes?.trim()
          ? existing.notes
          : (sig.note ?? existing.notes),
      })
      .where(masteryItemKeyInScope(scope, sig.key));
  } else {
    const fresh = applyEvidenceSignal(
      { seenCount: 0, errorCount: 0 },
      sig.kind,
      sig.evidenceContext,
      now,
    );
    await db.insert(masteryItem).values({
      id: crypto.randomUUID(),
      targetLanguage: scope,
      type: sig.type,
      key: sig.key,
      label: sig.label,
      status:
        conversationStatus([
          {
            createdAt: now,
            kind: sig.kind,
            source: "tutor",
            payloadJson: signalPayloadJson(sig),
          },
        ]) ?? fresh.status,
      seenCount: fresh.seenCount,
      errorCount: fresh.errorCount,
      lastSeenAt: now,
      lastRetrievedAt: retrieved ? now : null,
      example: sig.example ?? null,
      notes: sig.note ?? null,
    });
  }
}

// One turn of bookkeeping: derive signals → upsert one by one + persist events. A second occurrence of the same key is an update, not an insert.
async function recordAnalysisInner(
  analysis: TutorAnalysis,
  scope: string,
  turnId?: string,
  source: MasteryEventSource = "tutor",
  evidenceContext?: EvidenceContextInput,
): Promise<void> {
  const now = Date.now();
  const signals = deriveSignals(analysis).map((signal) => ({
    ...signal,
    evidenceContext: evidenceContext
      ? {
          ...evidenceContext,
          outcome:
            evidenceContext.outcome === "self_repaired" &&
            signal.kind === "correct"
              ? "self_repaired"
              : evidenceOutcomeForSignal(signal.kind),
        }
      : undefined,
  }));
  await recordSignalsInner(signals, scope, turnId, source, now);
}

async function recordSignalsInner(
  signals: Signal[],
  scope: string,
  turnId: string | undefined,
  source: MasteryEventSource,
  now: number = Date.now(),
): Promise<void> {
  for (const sig of await withConversation(signals, turnId)) {
    await upsertSignal(sig, now, scope);
    await insertMasteryEvent(sig, now, scope, turnId, source);
  }
}

// Serialization: correction runs fire-and-forget in the background (see orchestrator), multiple turns can run concurrently;
// but upsert is "read count → modify → write" — concurrent access loses increments (later write overwrites earlier write).
// Code is the ground truth for counts, must be deterministic — chain all bookkeeping onto a single promise chain, execute one turn at a time.
let recordQueue: Promise<unknown> = Promise.resolve();

function enqueueMasteryWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = recordQueue.then(task);
  recordQueue = next.catch(() => {});
  return next;
}

// source: where the evidence comes from — "tutor" for ordinary graded turns; the weak-spot drill passes "review"
// so its targeted retrieval evidence is distinguishable in the mastery-event audit trail.
export function recordAnalysis(
  analysis: TutorAnalysis,
  turnId?: string,
  source: MasteryEventSource = "tutor",
  evidenceContext?: EvidenceContextInput,
  targetLanguage?: string,
): Promise<void> {
  const requestedScope = targetLanguage
    ? normalizeMasteryLanguageScope(targetLanguage)
    : undefined;
  // Start the boot wait and freeze its resulting scope at API-call time. The
  // serialized writer may not run until later, after settings have changed.
  const scopeReady = ensureLegacyMasteryLanguageScope(requestedScope);
  return enqueueMasteryWrite(async () => {
    const scope = await scopeReady;
    await recordAnalysisInner(analysis, scope, turnId, source, evidenceContext);
  });
}

/**
 * Weak-item attempts may be retried after either the event write or the turn
 * metadata update fails. Append each turn/key/kind event once, then rebuild the
 * item from its event timeline. Rebuilding on every retry closes the crash gap
 * between event append and snapshot projection without incrementing twice.
 */
export function recordAnalysisIdempotent(
  analysis: TutorAnalysis,
  turnId: string,
  source: MasteryEventSource,
  evidenceContext: EvidenceContextInput,
  targetLanguage: string,
): Promise<void> {
  const scope = normalizeMasteryLanguageScope(targetLanguage);
  return enqueueMasteryWrite(async () => {
    await ensureLegacyMasteryLanguageScope(scope);
    const now = Date.now();
    const signals = deriveSignals(analysis).map((signal) => ({
      ...signal,
      evidenceContext: {
        ...evidenceContext,
        outcome:
          evidenceContext.outcome ?? evidenceOutcomeForSignal(signal.kind),
      },
    }));

    for (const sig of await withConversation(signals, turnId)) {
      let [item] = await db
        .select()
        .from(masteryItem)
        .where(masteryItemKeyInScope(scope, sig.key))
        .limit(1);
      if (!item) {
        await db.insert(masteryItem).values({
          id: crypto.randomUUID(),
          targetLanguage: scope,
          type: sig.type,
          key: sig.key,
          label: sig.label,
          status: statusFromCounts(0, 0),
          seenCount: 0,
          errorCount: 0,
          lastSeenAt: now,
          lastRetrievedAt: null,
          example: sig.example ?? null,
          notes: sig.note ?? null,
        });
        [item] = await db
          .select()
          .from(masteryItem)
          .where(masteryItemKeyInScope(scope, sig.key))
          .limit(1);
      } else {
        await db
          .update(masteryItem)
          .set({
            label: sig.label,
            example: sig.example ?? item.example,
            notes: item.notes?.trim() ? item.notes : (sig.note ?? item.notes),
          })
          .where(masteryItemKeyInScope(scope, sig.key));
      }

      const [existingEvent] = await db
        .select({ id: masteryEvent.id })
        .from(masteryEvent)
        .where(
          and(
            eq(masteryEvent.targetLanguage, scope),
            eq(masteryEvent.turnId, turnId),
            eq(masteryEvent.source, source),
            eq(masteryEvent.key, sig.key),
            eq(masteryEvent.kind, sig.kind),
          ),
        )
        .limit(1);
      if (!existingEvent) {
        const priorEvents = await db
          .select({
            createdAt: masteryEvent.createdAt,
            kind: masteryEvent.kind,
            source: masteryEvent.source,
            payloadJson: masteryEvent.payloadJson,
          })
          .from(masteryEvent)
          .where(masteryEventKeyInScope(scope, sig.key))
          .orderBy(asc(masteryEvent.createdAt));
        const eventAt = Math.max(
          now,
          (item?.lastSeenAt ?? 0) + 2,
          (priorEvents.at(-1)?.createdAt ?? 0) + 2,
        );
        const replay =
          priorEvents.length > 0 ? foldMasteryAccounting(priorEvents) : null;
        const snapshotHasUnloggedEvidence = item
          ? replay
            ? replay.seenCount !== item.seenCount ||
              replay.errorCount !== item.errorCount ||
              replay.status !== item.status ||
              replay.lastSeenAt !== item.lastSeenAt ||
              replay.lastRetrievedAt !== item.lastRetrievedAt
            : item.seenCount > 0 ||
              item.errorCount > 0 ||
              item.lastRetrievedAt !== null
          : false;
        if (item && snapshotHasUnloggedEvidence) {
          await insertMasteryEvent(
            {
              key: item.key,
              label: item.label,
              type: item.type,
              kind: "introduced",
              example: "Projection baseline for pre-event learning history",
              payload: projectionBaselinePayload(item),
            },
            eventAt - 1,
            scope,
            undefined,
            "manual",
          );
        }
        await insertMasteryEvent(sig, eventAt, scope, turnId, source);
      }
      await rebuildMasteryInner(sig.key, scope);
    }
  });
}

export function recordSignals(
  signals: Signal[],
  turnId?: string,
  source: MasteryEventSource = "review",
  targetLanguage?: string,
): Promise<void> {
  const requestedScope = targetLanguage
    ? normalizeMasteryLanguageScope(targetLanguage)
    : undefined;
  return recordSignalsInScope(signals, requestedScope, turnId, source);
}

function recordSignalsInScope(
  signals: Signal[],
  requestedScope: string | undefined,
  turnId?: string,
  source: MasteryEventSource = "review",
): Promise<void> {
  const normalized = signals.map((sig) => ({
    ...sig,
    key: normalizeKey(sig.key),
  }));
  const scopeReady = ensureLegacyMasteryLanguageScope(requestedScope);
  return enqueueMasteryWrite(async () => {
    const scope = await scopeReady;
    await recordSignalsInner(normalized, scope, turnId, source);
  });
}

// Word tokens of a sentence, lowercased with punctuation stripped — the comparison unit for listening bookkeeping.
// CJK has no spaces, so a regex split would treat a whole run of characters as one token and listening items
// could never be matched word by word; for those scripts use dictionary segmentation (Intl.Segmenter) instead.
function sentenceWords(sentence: string, targetLanguage?: string): Set<string> {
  const lower = sentence.toLowerCase();
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(lower)) {
    const seg = segmentWords(lower, languageToBcp47(targetLanguage ?? ""));
    if (seg.length) return new Set(seg);
  }
  return new Set(
    lower
      .split(/[^\p{L}\p{N}'’-]+/u)
      .map((w) => w.replace(/^['’-]+|['’-]+$/g, ""))
      .filter(Boolean),
  );
}

// Dictation bookkeeping (listening dimension only). The grader emits one "listening:<word>" issue per missed or
// misheard word — those become error signals. Correct evidence is derived in CODE, not by the LLM: every tracked
// listening word that appears in the spoken sentence and was NOT missed this turn was, by definition, heard
// correctly — emit a correct signal so listening items can actually recover (the old aggregate key only ever
// accumulated errors and sat at a permanent 100% error rate).
export async function recordDictationAnalysis(
  analysis: TutorAnalysis,
  standardAnswer: string,
  turnId?: string,
  targetLanguage?: string,
  evidenceContext?: EvidenceContextInput,
): Promise<void> {
  const scope = await ensureLegacyMasteryLanguageScope(
    targetLanguage ? normalizeMasteryLanguageScope(targetLanguage) : undefined,
  );
  const withContext = (signal: Signal): Signal => ({
    ...signal,
    evidenceContext: evidenceContext
      ? {
          ...evidenceContext,
          outcome: evidenceOutcomeForSignal(signal.kind),
        }
      : undefined,
  });
  const errorSignals = deriveSignals(analysis)
    .filter((sig) => sig.kind === "error" && isListeningKey(sig.key))
    .map(withContext);
  const missedKeys = new Set(errorSignals.map((sig) => normalizeKey(sig.key)));

  const tracked = await db
    .select({ key: masteryItem.key, label: masteryItem.label })
    .from(masteryItem)
    .where(
      and(
        masteryItemInScope(scope),
        like(masteryItem.key, `${LISTENING_KEY_PREFIX}%`),
      ),
    );
  const heardWords = sentenceWords(standardAnswer, targetLanguage);
  const correctSignals: Signal[] = tracked
    .filter(
      (item) =>
        !missedKeys.has(item.key) &&
        heardWords.has(item.key.slice(LISTENING_KEY_PREFIX.length)),
    )
    .map((item) =>
      withContext({
        key: item.key,
        label: item.label,
        type: "vocab" as const,
        kind: "correct" as const,
        example: standardAnswer,
      }),
    );

  const signals = [...errorSignals, ...correctSignals];
  if (signals.length === 0) return;
  await recordSignalsInScope(signals, scope, turnId, "tutor");
}

// PURE decision for replay-review (DictationReviewView) listening bookkeeping. The offline grader can't
// tell a mishearing from a typo, so — unlike the LLM path — replay NEVER creates new listening items: it
// only reinforces words already tracked in the listening dimension (surfaced earlier by the tutor). For
// each tracked listening word that appears in the spoken sentence: a missed word → error signal. Correct
// signals are emitted only when the whole expected sentence has no misses, so a partial failure cannot
// simultaneously strengthen unrelated tracked words. Words not yet tracked are ignored entirely.
// `missedTexts` are the raw display words the grader flagged "miss"; both they and the sentence are
// normalized through sentenceWords so they share one comparison vocabulary with the tracked keys.
export function deriveReplayListeningSignals(
  sentence: string,
  missedTexts: string[],
  tracked: { key: string; label: string }[],
  targetLanguage?: string,
  attemptCorrect?: boolean,
): Signal[] {
  if (tracked.length === 0) return [];
  const heardWords = sentenceWords(sentence, targetLanguage);
  const missedWords = new Set<string>();
  for (const text of missedTexts) {
    for (const word of sentenceWords(text, targetLanguage))
      missedWords.add(word);
  }
  const canAwardCorrect =
    (attemptCorrect ?? missedWords.size === 0) && missedWords.size === 0;
  return tracked
    .filter((item) =>
      heardWords.has(item.key.slice(LISTENING_KEY_PREFIX.length)),
    )
    .flatMap((item): Signal[] => {
      const word = item.key.slice(LISTENING_KEY_PREFIX.length);
      if (missedWords.has(word)) {
        return [
          {
            key: item.key,
            label: item.label,
            type: "vocab",
            kind: "error",
            example: sentence,
          },
        ];
      }
      // A partially wrong dictation attempt is not affirmative evidence for every
      // other tracked token that happened to appear in the sentence. Only a fully
      // correct attempt may strengthen them; otherwise record the observed misses.
      if (!canAwardCorrect) return [];
      return [
        {
          key: item.key,
          label: item.label,
          type: "vocab",
          kind: "correct",
          example: sentence,
        },
      ];
    });
}

// SHELL: load tracked listening items, derive signals (above), persist. Source "review" tags these as
// targeted replay evidence in the mastery-event audit trail. Caller restricts to audio mode and skips
// hinted-correct attempts (same guard as sentence progress) — see DictationReviewView.check().
export async function recordReplayListening(
  sentence: string,
  missedTexts: string[],
  targetLanguage?: string,
  turnId?: string,
  evidenceContext?: EvidenceContextInput,
  attemptCorrect?: boolean,
): Promise<void> {
  const scope = await ensureLegacyMasteryLanguageScope(
    targetLanguage ? normalizeMasteryLanguageScope(targetLanguage) : undefined,
  );
  const tracked = await db
    .select({ key: masteryItem.key, label: masteryItem.label })
    .from(masteryItem)
    .where(
      and(
        masteryItemInScope(scope),
        like(masteryItem.key, `${LISTENING_KEY_PREFIX}%`),
      ),
    );
  const signals = deriveReplayListeningSignals(
    sentence,
    missedTexts,
    tracked,
    targetLanguage,
    attemptCorrect,
  ).map((signal) => ({
    ...signal,
    evidenceContext: evidenceContext
      ? {
          ...evidenceContext,
          outcome: evidenceOutcomeForSignal(signal.kind),
        }
      : undefined,
  }));
  if (signals.length === 0) return;
  await recordSignalsInScope(signals, scope, turnId, "review");
}

// Listening words worth re-exposing in the next dictation sentences: tracked listening items that are not yet
// reliably heard, most-missed and most-recent first. Returns the bare words (the label is the word verbatim).
export async function getListeningFocusWords(
  limit = 6,
  targetLanguage?: string,
): Promise<string[]> {
  const scope = await activeMasteryScope(targetLanguage);
  const rows = await db
    .select({ key: masteryItem.key, label: masteryItem.label })
    .from(masteryItem)
    .where(
      and(
        masteryItemInScope(scope),
        like(masteryItem.key, `${LISTENING_KEY_PREFIX}%`),
        sql`${effectiveStatusSql} <> 'known'`,
      ),
    )
    .orderBy(
      sql`(${masteryItem.errorCount} * 1.0 / (${masteryItem.seenCount} + 2)) DESC`,
      desc(masteryItem.lastSeenAt),
    )
    .limit(limit);
  return rows.map(
    (row) => row.label.trim() || row.key.slice(LISTENING_KEY_PREFIX.length),
  );
}

// Count of listening words still shaky — drives the daily-training dictation suggestion.
export async function countListeningFocusWords(
  targetLanguage?: string,
): Promise<number> {
  const scope = await activeMasteryScope(targetLanguage);
  const rows = await db
    .select({ n: sql<number>`count(*)` })
    .from(masteryItem)
    .where(
      and(
        masteryItemInScope(scope),
        like(masteryItem.key, `${LISTENING_KEY_PREFIX}%`),
        sql`${effectiveStatusSql} <> 'known'`,
      ),
    );
  return rows[0]?.n ?? 0;
}

// Weak-items table for the tutor agent: prioritize struggling, high error rate, recently seen.
export async function getWeakList(
  limit = 15,
  targetLanguage?: string,
): Promise<WeakItem[]> {
  const scope = await activeMasteryScope(targetLanguage);
  const rows = await db
    .select({
      key: masteryItem.key,
      label: masteryItem.label,
      type: masteryItem.type,
      status: effectiveStatusSql,
      example: masteryItem.example,
      notes: masteryItem.notes,
    })
    .from(masteryItem)
    .where(
      and(sql`${effectiveStatusSql} <> 'known'`, excludeListeningKeys(scope)),
    )
    .orderBy(
      // +2 denominator shrinkage: pushes sparse items down so that "1/1 error = 100%" noise
      // doesn't outrank a genuinely recurring problem like 6/9 (6/11≈0.55 > 1/3≈0.33).
      sql`(${masteryItem.errorCount} * 1.0 / (${masteryItem.seenCount} + 2)) DESC`,
      desc(masteryItem.lastSeenAt),
    )
    .limit(limit);
  return rows;
}

export interface MasteryKeyHint {
  key: string;
  label: string;
  type: string;
  status: string;
}

export async function getMasteryKeyHints(
  limit = 40,
  targetLanguage?: string,
): Promise<MasteryKeyHint[]> {
  const scope = await activeMasteryScope(targetLanguage);
  return db
    .select({
      key: masteryItem.key,
      label: masteryItem.label,
      type: masteryItem.type,
      status: effectiveStatusSql,
    })
    .from(masteryItem)
    .where(excludeListeningKeys(scope))
    .orderBy(desc(masteryItem.lastSeenAt))
    .limit(limit);
}

export async function getAllMastery(
  targetLanguage?: string,
): Promise<MasteryItem[]> {
  const scope = await activeMasteryScope(targetLanguage);
  const rows = await db
    .select()
    .from(masteryItem)
    .where(masteryItemInScope(scope))
    .orderBy(desc(masteryItem.lastSeenAt));
  return rows.map((row) => ({ ...row, status: effectiveStatus(row) }));
}

// Evidence timeline for one learning item: every recorded observation (error /
// correct / introduced / gap) behind the current counters, newest first. This is
// what makes the snapshot auditable — the data page shows it when a row expands.
export async function listMasteryEvents(
  key: string,
  limit = 50,
  targetLanguage?: string,
): Promise<MasteryEventRow[]> {
  const scope = await activeMasteryScope(targetLanguage);
  return db
    .select()
    .from(masteryEvent)
    .where(masteryEventKeyInScope(scope, normalizeKey(key)))
    .orderBy(desc(masteryEvent.createdAt))
    .limit(limit);
}

// "Your text → correct form" (+ a short native-language explanation) for an error
// item, parsed from its most recent error event's stored issue payload. The fix
// isn't on the snapshot row (mastery_item.example holds only the original span),
// so the data page reads it from the audit trail to show the correction inline
// without an LLM call.
export interface MasteryCorrection {
  original: string;
  corrected: string;
  explanation: string;
}

function parseCorrection(payloadJson: string | null): MasteryCorrection | null {
  if (!payloadJson) return null;
  try {
    const issue = (JSON.parse(payloadJson) as { issue?: unknown }).issue as
      | {
          span_original?: string;
          span_corrected?: string;
          explanation?: string;
        }
      | undefined;
    if (!issue) return null;
    const original = issue.span_original?.trim() ?? "";
    const corrected = issue.span_corrected?.trim() ?? "";
    if (!corrected || corrected === original) return null;
    return {
      original,
      corrected,
      explanation: issue.explanation?.trim() ?? "",
    };
  } catch {
    return null;
  }
}

// Latest correction per key for the given items. One batched query over error
// events (newest first); for each key we keep the newest event that carries a
// usable fix.
export async function getLatestCorrections(
  keys: string[],
  targetLanguage?: string,
): Promise<Map<string, MasteryCorrection>> {
  if (keys.length === 0) return new Map();
  const scope = await activeMasteryScope(targetLanguage);
  const normalized = Array.from(new Set(keys.map(normalizeKey)));
  const rows = await db
    .select({
      key: masteryEvent.key,
      payloadJson: masteryEvent.payloadJson,
    })
    .from(masteryEvent)
    .where(
      and(
        masteryEventInScope(scope),
        inArray(masteryEvent.key, normalized),
        eq(masteryEvent.kind, "error"),
      ),
    )
    .orderBy(desc(masteryEvent.createdAt));

  const out = new Map<string, MasteryCorrection>();
  for (const row of rows) {
    if (out.has(row.key)) continue;
    const correction = parseCorrection(row.payloadJson);
    if (correction) out.set(row.key, correction);
  }
  return out;
}

// Recompute one item's accounting (counts / status / lastSeenAt) from its full event timeline and write
// it back, leaving user-owned fields (notes / label / example) untouched. This is the deterministic
// projector that makes scoring-formula changes safe and auditable: change the formula in
// foldMasteryAccounting, then rebuild. A no-op when the key has no item row (e.g. events orphaned by a
// prior delete) — the update simply matches nothing.
function projectionBaselinePayload(item: MasteryItem) {
  return {
    manual_action: "projection_baseline",
    status: item.status,
    seenCount: item.seenCount,
    errorCount: item.errorCount,
    lastSeenAt: item.lastSeenAt,
    lastRetrievedAt: item.lastRetrievedAt,
  };
}

function manualTimelineNeedsBaseline(
  events: Pick<MasteryEventRow, "source" | "payloadJson">[],
): boolean {
  return events.some((event) => {
    if (event.source !== "manual") return false;
    if (!event.payloadJson) return true;
    try {
      const payload = JSON.parse(event.payloadJson) as Record<string, unknown>;
      if (payload.manual_action === "projection_baseline") return false;
      // These are learner intent/audit records, not accounting inputs.
      if (
        payload.manual_action === "create_mastery_item" ||
        payload.manual_action === "set_status" ||
        payload.manual_action === "mark_known" ||
        payload.manual_action === "clear_status_override"
      )
        return false;
      return payload.manual_action === "merge_mastery_items";
    } catch {
      return true;
    }
  });
}

async function rebuildMasteryInner(key: string, scope: string): Promise<void> {
  const k = normalizeKey(key);
  const [item] = await db
    .select()
    .from(masteryItem)
    .where(masteryItemKeyInScope(scope, k))
    .limit(1);
  if (!item) return;

  let events = await db
    .select({
      createdAt: masteryEvent.createdAt,
      kind: masteryEvent.kind,
      source: masteryEvent.source,
      payloadJson: masteryEvent.payloadJson,
    })
    .from(masteryEvent)
    .where(masteryEventKeyInScope(scope, k))
    .orderBy(asc(masteryEvent.createdAt));
  if (events.length === 0) return;

  // Old manual create/merge events did not contain enough state to replay safely. Establish one explicit
  // snapshot boundary before rebuilding; later formula changes can still reinterpret every event after it.
  if (manualTimelineNeedsBaseline(events)) {
    const now = Date.now();
    const baseline = projectionBaselinePayload(item);
    await insertMasteryEvent(
      {
        key: item.key,
        label: item.label,
        type: item.type,
        kind: "introduced",
        example: "Projection baseline for legacy manual history",
        payload: baseline,
      },
      now,
      scope,
      undefined,
      "manual",
    );
    events = [
      ...events,
      {
        createdAt: now,
        kind: "introduced" as const,
        source: "manual" as const,
        payloadJson: JSON.stringify(baseline),
      },
    ];
  }

  // A row with only learner/manual audit actions has no evidence to rebuild.
  // Preserve its creation timestamp and computed snapshot; the override fields
  // already live independently on mastery_item.
  const hasAccountingInput = events.some((event) => {
    if (event.source !== "manual") return true;
    try {
      const payload = JSON.parse(event.payloadJson ?? "null") as Record<
        string,
        unknown
      > | null;
      return payload?.manual_action === "projection_baseline";
    } catch {
      return false;
    }
  });
  if (!hasAccountingInput) return;

  const acc = foldMasteryAccounting(events);
  await db
    .update(masteryItem)
    .set({
      seenCount: acc.seenCount,
      errorCount: acc.errorCount,
      status: acc.status,
      lastSeenAt: acc.lastSeenAt,
      lastRetrievedAt: acc.lastRetrievedAt,
    })
    .where(masteryItemKeyInScope(scope, k));
}

export function rebuildMastery(key: string): Promise<void> {
  const scopeReady = ensureLegacyMasteryLanguageScope();
  return enqueueMasteryWrite(async () => {
    const scope = await scopeReady;
    await rebuildMasteryInner(key, scope);
  });
}

// Rebuild every item that has events. Use after a scoring-formula change. Returns the number of keys
// processed. Serialized through the same write chain as ordinary bookkeeping (the DB client queues writes).
export async function rebuildAllMastery(): Promise<number> {
  const scope = await activeMasteryScope();
  const keys = await db
    .selectDistinct({ key: masteryEvent.key })
    .from(masteryEvent)
    .where(masteryEventInScope(scope));
  for (const { key } of keys) {
    await enqueueMasteryWrite(() => rebuildMasteryInner(key, scope));
  }
  return keys.length;
}

export async function updateMasteryItem(
  key: string,
  patch: { label?: string; notes?: string | null; example?: string | null },
  targetLanguage?: string,
): Promise<void> {
  const scope = await activeMasteryScope(targetLanguage);
  const updates: Partial<typeof masteryItem.$inferInsert> = {};
  if (patch.label !== undefined) updates.label = patch.label.trim();
  if (patch.notes !== undefined)
    updates.notes = patch.notes?.trim() ? patch.notes.trim() : null;
  if (patch.example !== undefined)
    updates.example = patch.example?.trim() ? patch.example.trim() : null;

  if (Object.keys(updates).length === 0) return;
  await db
    .update(masteryItem)
    .set(updates)
    .where(masteryItemKeyInScope(scope, normalizeKey(key)));
}

export async function createManualMasteryItem(
  input: {
    key: string;
    label: string;
    type: MasteryType;
    status?: MasteryStatus;
    example?: string | null;
    notes?: string | null;
  },
  targetLanguage?: string,
): Promise<void> {
  const scope = await activeMasteryScope(targetLanguage);
  const now = Date.now();
  const key = normalizeKey(input.key);
  const status = input.status ?? "learning";
  const [existing] = await db
    .select({ key: masteryItem.key })
    .from(masteryItem)
    .where(masteryItemKeyInScope(scope, key))
    .limit(1);

  if (existing) {
    await updateMasteryItem(key, {
      label: input.label,
      example: input.example,
      notes: input.notes,
    });
    await setMasteryStatus(key, status);
    return;
  }

  // Creating an item is learner intent, not proof that it was recalled or missed.
  // Start the computed ledger empty and represent any requested status solely as
  // an override; future practice evidence owns counts, computed status and retention.
  const computedStatus = statusFromCounts(0, 0);

  await db.insert(masteryItem).values({
    id: crypto.randomUUID(),
    targetLanguage: scope,
    type: input.type,
    key,
    label: input.label.trim(),
    status: computedStatus,
    statusOverride: status === computedStatus ? null : status,
    statusOverrideAt: status === computedStatus ? null : now,
    statusOverrideReason: status === computedStatus ? null : "manual_create",
    seenCount: 0,
    errorCount: 0,
    lastSeenAt: now,
    lastRetrievedAt: null,
    example: input.example?.trim() || null,
    notes: input.notes?.trim() || null,
  });

  await insertMasteryEvent(
    {
      key,
      label: input.label.trim(),
      type: input.type,
      kind: "introduced",
      example: "Created by natural-language data edit",
      payload: {
        manual_action: "create_mastery_item",
        requested_status: status,
      },
    },
    now,
    scope,
    undefined,
    "manual",
  );
}

export async function setMasteryStatus(
  key: string,
  status: MasteryStatus,
  targetLanguage?: string,
): Promise<void> {
  const scope = await activeMasteryScope(targetLanguage);
  const normalized = normalizeKey(key);
  const [existing] = await db
    .select()
    .from(masteryItem)
    .where(masteryItemKeyInScope(scope, normalized))
    .limit(1);
  if (!existing) return;

  const now = Date.now();
  await db
    .update(masteryItem)
    .set({
      statusOverride: status,
      statusOverrideAt: now,
      statusOverrideReason: "confirmed_manual_edit",
    })
    .where(masteryItemKeyInScope(scope, normalized));

  await insertMasteryEvent(
    {
      key: existing.key,
      label: existing.label,
      type: existing.type,
      kind: "introduced",
      example: `Status set to ${status} by user`,
      payload: { manual_action: "set_status", status },
    },
    now,
    scope,
    undefined,
    "manual",
  );
}

/** Return an item to its evidence-derived status without changing evidence. */
export async function clearMasteryStatusOverride(
  key: string,
  targetLanguage?: string,
): Promise<void> {
  const scope = await activeMasteryScope(targetLanguage);
  const normalized = normalizeKey(key);
  const [existing] = await db
    .select()
    .from(masteryItem)
    .where(masteryItemKeyInScope(scope, normalized))
    .limit(1);
  if (!existing?.statusOverride) return;

  const now = Date.now();
  await db
    .update(masteryItem)
    .set({
      statusOverride: null,
      statusOverrideAt: null,
      statusOverrideReason: null,
    })
    .where(masteryItemKeyInScope(scope, normalized));

  await insertMasteryEvent(
    {
      key: existing.key,
      label: existing.label,
      type: existing.type,
      kind: "introduced",
      example: "Returned to evidence-derived status by user",
      payload: {
        manual_action: "clear_status_override",
        previous_status: existing.statusOverride,
      },
    },
    now,
    scope,
    undefined,
    "manual",
  );
}

export async function deleteMasteryItem(
  key: string,
  targetLanguage?: string,
): Promise<void> {
  const scope = await activeMasteryScope(targetLanguage);
  await db
    .delete(masteryItem)
    .where(masteryItemKeyInScope(scope, normalizeKey(key)));
}

export async function mergeMasteryItems(
  sourceKeyRaw: string,
  targetKeyRaw: string,
  targetLanguage?: string,
): Promise<void> {
  const scope = await activeMasteryScope(targetLanguage);
  const sourceKey = normalizeKey(sourceKeyRaw);
  const targetKey = normalizeKey(targetKeyRaw);
  if (!sourceKey || !targetKey || sourceKey === targetKey) return;

  const [source, target] = await Promise.all([
    db
      .select()
      .from(masteryItem)
      .where(masteryItemKeyInScope(scope, sourceKey))
      .limit(1),
    db
      .select()
      .from(masteryItem)
      .where(masteryItemKeyInScope(scope, targetKey))
      .limit(1),
  ]);
  const from = source[0];
  const to = target[0];
  if (!from || !to) return;

  const seenCount = to.seenCount + from.seenCount;
  const errorCount = to.errorCount + from.errorCount;
  const now = Date.now();
  const lastSeenAt = Math.max(to.lastSeenAt, from.lastSeenAt, now);
  const lastRetrievedAt = Math.max(
    to.lastRetrievedAt ?? 0,
    from.lastRetrievedAt ?? 0,
  );
  await db
    .update(masteryItem)
    .set({
      seenCount,
      errorCount,
      status: statusFromCounts(seenCount, errorCount),
      statusOverride: to.statusOverride ?? from.statusOverride,
      statusOverrideAt: to.statusOverrideAt ?? from.statusOverrideAt,
      statusOverrideReason:
        to.statusOverrideReason ?? from.statusOverrideReason,
      lastSeenAt,
      lastRetrievedAt: lastRetrievedAt || null,
      example: to.example ?? from.example,
      notes: to.notes?.trim() ? to.notes : from.notes,
    })
    .where(masteryItemKeyInScope(scope, targetKey));

  await db
    .update(masteryEvent)
    .set({ key: targetKey, label: to.label, type: to.type })
    .where(masteryEventKeyInScope(scope, sourceKey));
  await db.delete(masteryItem).where(masteryItemKeyInScope(scope, sourceKey));
  await insertMasteryEvent(
    {
      key: targetKey,
      label: to.label,
      type: to.type,
      kind: "introduced",
      example: `Merged ${sourceKey} into ${targetKey}`,
      payload: {
        manual_action: "projection_baseline",
        sourceKey,
        targetKey,
        status: statusFromCounts(seenCount, errorCount),
        seenCount,
        errorCount,
        lastSeenAt,
        lastRetrievedAt: lastRetrievedAt || null,
      },
    },
    now,
    scope,
    undefined,
    "manual",
  );
}

export async function markMasteryKnown(
  key: string,
  targetLanguage?: string,
): Promise<void> {
  const scope = await activeMasteryScope(targetLanguage);
  const normalized = normalizeKey(key);
  const [existing] = await db
    .select()
    .from(masteryItem)
    .where(masteryItemKeyInScope(scope, normalized))
    .limit(1);
  if (!existing) return;

  const now = Date.now();
  await db
    .update(masteryItem)
    .set({
      statusOverride: "known",
      statusOverrideAt: now,
      statusOverrideReason: "learner_marked_known",
    })
    .where(masteryItemKeyInScope(scope, normalized));

  await insertMasteryEvent(
    {
      key: existing.key,
      label: existing.label,
      type: existing.type,
      kind: "introduced",
      example: "Marked known by user",
      payload: { manual_action: "mark_known" },
    },
    now,
    scope,
    undefined,
    "manual",
  );
}

// Review candidates (selected by code, naturally reused by the conversation agent). Complements the weak-items table:
// weak-items gives "recently and most frequently wrong"; this gives non-known items "learned/practiced but not reviewed longest" —
// best suited for interleaving one or two into casual conversation.
// This moves "review via passive reuse" from "hoping the maintainer agent writes it into prose" to a code-controlled, targeted selection (L1).
export interface ReviewItem {
  key: string;
  label: string;
  type: string;
  status: string;
  example: string | null;
  notes: string | null;
  retention: number;
  dueScore: number;
  practicePlan: PracticePlan;
}

// Review candidates feed natural reuse in conversation. Includes non-known items AND "known" items whose
// recall has decayed (rankReviewDue applies the threshold) — so a word mastered months ago resurfaces
// instead of being retired forever. Listening/drill keys are excluded.
export async function getReviewDueList(
  limit = 5,
  targetLanguage?: string,
): Promise<ReviewItem[]> {
  const scope = await activeMasteryScope(targetLanguage);
  const rows = await db
    .select({
      key: masteryItem.key,
      label: masteryItem.label,
      type: masteryItem.type,
      status: effectiveStatusSql,
      seenCount: masteryItem.seenCount,
      errorCount: masteryItem.errorCount,
      lastSeenAt: masteryItem.lastSeenAt,
      lastRetrievedAt: masteryItem.lastRetrievedAt,
      example: masteryItem.example,
      notes: masteryItem.notes,
    })
    .from(masteryItem)
    .where(excludeListeningKeys(scope));
  if (rows.length === 0) return [];

  const events = await db
    .select({
      key: masteryEvent.key,
      createdAt: masteryEvent.createdAt,
      kind: masteryEvent.kind,
      source: masteryEvent.source,
      payloadJson: masteryEvent.payloadJson,
    })
    .from(masteryEvent)
    .where(
      and(
        masteryEventInScope(scope),
        inArray(
          masteryEvent.key,
          rows.map((item) => item.key),
        ),
      ),
    )
    .orderBy(desc(masteryEvent.createdAt));

  const eventsByKey = new Map<string, typeof events>();
  const latestEvidence = new Map<
    string,
    ReturnType<typeof evidenceContextFromPayload>
  >();
  for (const event of events) {
    const existing = eventsByKey.get(event.key);
    if (existing) {
      existing.push(event);
    } else {
      eventsByKey.set(event.key, [event]);
    }
    if (!latestEvidence.has(event.key)) {
      const context = evidenceContextFromPayload(event.payloadJson);
      if (context) latestEvidence.set(event.key, context);
    }
  }

  const rankable = rows.map((row) => {
    const model = foldRetentionModel(eventsByKey.get(row.key) ?? []);
    return {
      ...row,
      stabilityDays: model.stabilityDays || null,
      difficulty: model.difficulty,
      lastRetrievedAt: model.lastRetrievedAt ?? row.lastRetrievedAt,
    };
  });
  const ranked = rankReviewDue(rankable, Date.now(), limit);
  if (ranked.length === 0) return [];
  return ranked.map((r) => ({
    key: r.key,
    label: r.label,
    type: r.type,
    status: r.status,
    example: r.example,
    notes: r.notes,
    retention: r.retention,
    dueScore: r.dueScore,
    practicePlan: buildPracticePlan(r, latestEvidence.get(r.key)),
  }));
}

export interface ComfortableItem {
  key: string;
  label: string;
  type: string;
  status: string;
  example: string | null;
  notes: string | null;
}

export async function getComfortableList(
  limit = 8,
  targetLanguage?: string,
): Promise<ComfortableItem[]> {
  const scope = await activeMasteryScope(targetLanguage);
  return db
    .select({
      key: masteryItem.key,
      label: masteryItem.label,
      type: masteryItem.type,
      status: effectiveStatusSql,
      example: masteryItem.example,
      notes: masteryItem.notes,
    })
    .from(masteryItem)
    .where(
      and(sql`${effectiveStatusSql} = 'known'`, excludeListeningKeys(scope)),
    )
    .orderBy(desc(masteryItem.seenCount), desc(masteryItem.lastSeenAt))
    .limit(limit);
}

// Aggregated input for the maintainer agent. Code queries and feeds this in; don't let the LLM compute it.
export interface MaintainerData {
  weak: {
    label: string;
    key: string;
    type: string;
    errorCount: number;
    seenCount: number;
    status: string;
    lastSeenAt: number;
    example: string | null;
    notes: string | null;
  }[];
  recentlyKnown: { label: string; key: string }[];
}

export async function getMaintainerData(
  targetLanguage?: string,
): Promise<MaintainerData> {
  const scope = await activeMasteryScope(targetLanguage);
  const weak = await db
    .select({
      label: masteryItem.label,
      key: masteryItem.key,
      type: masteryItem.type,
      errorCount: masteryItem.errorCount,
      seenCount: masteryItem.seenCount,
      status: effectiveStatusSql,
      lastSeenAt: masteryItem.lastSeenAt,
      example: masteryItem.example,
      notes: masteryItem.notes,
    })
    .from(masteryItem)
    .where(
      and(sql`${effectiveStatusSql} <> 'known'`, excludeListeningKeys(scope)),
    )
    .orderBy(
      // +2 denominator shrinkage: pushes sparse items down so that "1/1 error = 100%" noise
      // doesn't outrank a genuinely recurring problem like 6/9 (6/11≈0.55 > 1/3≈0.33).
      sql`(${masteryItem.errorCount} * 1.0 / (${masteryItem.seenCount} + 2)) DESC`,
      desc(masteryItem.lastSeenAt),
    )
    .limit(15);

  const recentlyKnown = await db
    .select({ label: masteryItem.label, key: masteryItem.key })
    .from(masteryItem)
    .where(
      and(
        masteryItemInScope(scope),
        sql`${effectiveStatusSql} = 'known'`,
        excludeListeningKeys(scope),
      ),
    )
    .orderBy(desc(masteryItem.lastSeenAt))
    .limit(10);

  return { weak, recentlyKnown };
}
