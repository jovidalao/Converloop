import { and, asc, count, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { HistoryTurn } from "../agents/history-messages";
import type { TutorAnalysis } from "../agents/schema";
import {
  parseWeakItemsAttemptMetadata,
  setWeakItemsBookkeepingStatusInJson,
  WEAK_ITEMS_ATTEMPT_METADATA_KEY,
  type WeakItemsAttemptMetadata,
  type WeakItemsBookkeepingStatus,
} from "../drills/weak-items-state";
import { staticT } from "../i18n";
import { db } from "./client";
import {
  conversation,
  TURN_ORIGIN_VALUES,
  type Turn,
  type TurnOrigin,
  turn,
} from "./schema";

const TURN_ORIGINS = new Set<string>(TURN_ORIGIN_VALUES);

export function effectiveTurnOrigin(
  value: Pick<Turn, "origin" | "displayText">,
): TurnOrigin {
  if (TURN_ORIGINS.has(value.origin)) return value.origin;
  return value.displayText ? "prompt_command" : "user_authored";
}

/** The only text a persisted turn may expose to bubbles, search, summaries, or later history. */
export function visibleTurnInput(
  value: Pick<Turn, "userInput" | "displayText" | "origin">,
): string {
  // displayText is a compatibility escape hatch for a legacy/imported prompt row
  // whose user_input has not yet been normalized by migration v59.
  if (effectiveTurnOrigin(value) === "prompt_command" && value.displayText) {
    return value.displayText;
  }
  return value.userInput;
}

export async function persistTurn(
  conversationId: string,
  userInput: string,
  reply: string,
  analysis: TutorAnalysis | null,
  id: string = crypto.randomUUID(),
  opts: {
    excludeFromContext?: boolean;
    displayText?: string;
    origin?: TurnOrigin;
    internalInstruction?: string;
    createdAt?: number;
    weakItemsAttempt?: WeakItemsAttemptMetadata;
  } = {},
): Promise<string> {
  const origin =
    opts.origin ?? (opts.displayText ? "prompt_command" : "user_authored");
  let visibleInput = userInput;
  let internalInstruction = opts.internalInstruction?.trim() || null;

  // Keep callers compiled against the pre-v59 API safe: they passed the
  // expanded instruction as userInput and the visible command as displayText.
  if (origin === "prompt_command" && !internalInstruction && opts.displayText) {
    visibleInput = opts.displayText;
    internalInstruction = userInput.trim() || null;
  }
  if (origin === "prompt_command" && !internalInstruction) {
    throw new Error("Prompt-command turns require an internal instruction");
  }
  if (origin === "user_authored" && internalInstruction) {
    throw new Error("User-authored turns cannot carry an internal instruction");
  }

  await db.insert(turn).values({
    id,
    createdAt: opts.createdAt ?? Date.now(),
    userInput: visibleInput,
    reply,
    analysisJson: analysis
      ? serializeTurnFeedback(
          analysis,
          undefined,
          undefined,
          opts.weakItemsAttempt,
        )
      : null,
    conversationId,
    excludeFromContext: opts.excludeFromContext ? 1 : 0,
    displayText: opts.displayText ?? null,
    origin,
    internalInstruction,
  });
  return id;
}

// Overwrite the AI reply for a turn (used by "regenerate"). The correction is left unchanged — only the AI sentence is replaced.
export async function updateTurnReply(
  id: string,
  reply: string,
): Promise<void> {
  await db.update(turn).set({ reply }).where(eq(turn.id, id));
}

export async function updateTurnAnalysis(
  id: string,
  analysis: TutorAnalysis | null,
  prose?: string | null,
  diagnostic?: string | null,
): Promise<void> {
  await db
    .update(turn)
    .set({ analysisJson: serializeTurnFeedback(analysis, prose, diagnostic) })
    .where(eq(turn.id, id));
}

export async function updateWeakItemsBookkeepingStatus(
  id: string,
  status: WeakItemsBookkeepingStatus,
): Promise<void> {
  const existing = await getTurn(id);
  if (!existing?.analysisJson) {
    throw new Error("Weak-item attempt analysis is missing");
  }
  await db
    .update(turn)
    .set({
      analysisJson: setWeakItemsBookkeepingStatusInJson(
        existing.analysisJson,
        status,
      ),
    })
    .where(eq(turn.id, id));
}

const PROSE_FEEDBACK_MARKER = "__prose_feedback";

export interface ChatTurn {
  id: string;
  userText: string;
  partnerText?: string;
  analysis: TutorAnalysis | null;
  analysisProse?: string | null;
  analysisPending?: boolean;
  analysisError?: string | null;
  /** Developer diagnostic for a degraded correction (raw previews etc.); rendered collapsed, not as the error line. */
  analysisDiagnostic?: string | null;
  /** /btw off-record turn: still shown in history, answered standalone, excluded from future context and not corrected. */
  excludeFromContext?: boolean;
  /** Prompt-macro turn (/topic, /learn, /surprise): verbatim command text to render in the bubble instead of userText. */
  displayText?: string;
  /** Stable source of this exchange. Optional only for optimistic/legacy UI objects. */
  origin?: TurnOrigin;
  /** History inherited by an edit-created branch; visible context, not fresh practice evidence. */
  copiedFromTurnId?: string;
}

export function serializeTurnFeedback(
  analysis: TutorAnalysis | null,
  prose?: string | null,
  diagnostic?: string | null,
  weakItemsAttempt?: WeakItemsAttemptMetadata,
): string | null {
  if (analysis) {
    return JSON.stringify(
      weakItemsAttempt
        ? {
            ...analysis,
            [WEAK_ITEMS_ATTEMPT_METADATA_KEY]: weakItemsAttempt,
          }
        : analysis,
    );
  }
  if (prose?.trim()) {
    return JSON.stringify({
      [PROSE_FEEDBACK_MARKER]: true,
      body: prose.trim(),
      diagnostic: diagnostic?.trim() || undefined,
    });
  }
  return null;
}

function parseStructuredAnalysisJson(json: string): TutorAnalysis | null {
  try {
    const v = JSON.parse(json) as Record<string, unknown>;
    if (v[PROSE_FEEDBACK_MARKER] === true) return null;
    return v as TutorAnalysis;
  } catch {
    return null;
  }
}

export function parseTurnFeedback(json: string | null): {
  analysis: TutorAnalysis | null;
  prose: string | null;
  diagnostic: string | null;
} {
  if (!json) return { analysis: null, prose: null, diagnostic: null };
  try {
    const v = JSON.parse(json) as Record<string, unknown>;
    if (v[PROSE_FEEDBACK_MARKER] === true && typeof v.body === "string") {
      return {
        analysis: null,
        prose: v.body,
        diagnostic: typeof v.diagnostic === "string" ? v.diagnostic : null,
      };
    }
    return {
      analysis: parseStructuredAnalysisJson(json),
      prose: null,
      diagnostic: null,
    };
  } catch {
    return { analysis: null, prose: null, diagnostic: null };
  }
}

// Restore chat history for a conversation from the DB (chronological order), loaded when ChatView mounts.
export async function loadChatHistory(
  conversationId: string,
  limit = 200,
): Promise<ChatTurn[]> {
  const turns = await getRecentTurnsForConversation(conversationId, limit);
  return turns.map((t) => {
    const { analysis, prose, diagnostic } = parseTurnFeedback(t.analysisJson);
    const weakAttempt = parseWeakItemsAttemptMetadata(t.analysisJson, t.id);
    const weakBookkeepingPending = weakAttempt?.bookkeeping === "pending";
    return {
      id: t.id,
      userText: t.userInput,
      partnerText: weakBookkeepingPending ? undefined : t.reply,
      analysis,
      analysisProse: prose,
      analysisDiagnostic: diagnostic,
      analysisError: weakBookkeepingPending
        ? staticT("errors.weakDrillBookkeepingRetry")
        : undefined,
      excludeFromContext: t.excludeFromContext === 1,
      displayText: t.displayText ?? undefined,
      origin: effectiveTurnOrigin(t),
      copiedFromTurnId: t.copiedFromTurnId ?? undefined,
    };
  });
}

export function parseTurnAnalysis(json: string | null): TutorAnalysis | null {
  return parseTurnFeedback(json).analysis;
}

/** Stable SQL scope for learner-authored production evidence. */
export function productionTurnInLanguage(targetLanguageScope: string) {
  return and(
    isNull(turn.copiedFromTurnId),
    eq(turn.origin, "user_authored"),
    eq(turn.excludeFromContext, 0),
    eq(conversation.targetLanguage, targetLanguageScope),
  )!;
}

// Most-recent PRODUCTION turns for one normalized target language. Dictation
// turns are excluded below: their analyses grade transcription against a fixed
// sentence, and counting those issues as production errors would distort
// production calibration.
export async function getRecentProductionTurns(
  targetLanguageScope: string,
  limit = 20,
): Promise<Turn[]> {
  const rows = await db
    .select({ turn, modifiers: conversation.agentModifiersJson })
    .from(turn)
    .innerJoin(conversation, eq(turn.conversationId, conversation.id))
    .where(productionTurnInLanguage(targetLanguageScope))
    .orderBy(desc(turn.createdAt), desc(turn.id))
    .limit(limit * 3);
  const picked: Turn[] = [];
  for (const row of rows) {
    if (row.modifiers) {
      try {
        const mods = JSON.parse(row.modifiers) as {
          dictation?: unknown;
          drill?: { def?: { interaction?: string } };
        };
        const drillInteraction = mods?.drill?.def?.interaction;
        if (
          mods &&
          (mods.dictation || (drillInteraction && drillInteraction !== "chat"))
        )
          continue;
      } catch {
        // Corrupt modifiers: treat as a normal practice conversation.
      }
    }
    picked.push(row.turn);
    if (picked.length >= limit) break;
  }
  return picked.reverse(); // chronological order
}

// Global most-recent turns (cross-conversation). Used only by explicitly scoped
// learning-data tools such as `today_turns`; profile maintenance never reads it.
export async function getRecentTurns(
  targetLanguageScope: string,
  limit = 6,
): Promise<Turn[]> {
  const rows = await db
    .select({ turn })
    .from(turn)
    .innerJoin(conversation, eq(turn.conversationId, conversation.id))
    .where(
      and(
        isNull(turn.copiedFromTurnId),
        eq(conversation.targetLanguage, targetLanguageScope),
      ),
    )
    .orderBy(desc(turn.createdAt), desc(turn.id))
    .limit(limit);
  return rows.map((row) => row.turn).reverse();
}

export async function getTurnsSince(
  sinceMs: number,
  targetLanguageScope: string,
  limit = 24,
): Promise<Turn[]> {
  const rows = await db
    .select({ turn })
    .from(turn)
    .innerJoin(conversation, eq(turn.conversationId, conversation.id))
    .where(
      and(
        gt(turn.createdAt, sinceMs),
        isNull(turn.copiedFromTurnId),
        eq(conversation.targetLanguage, targetLanguageScope),
      ),
    )
    .orderBy(desc(turn.createdAt), desc(turn.id))
    .limit(limit);
  return rows.map((row) => row.turn).reverse();
}

export async function getTurn(id: string): Promise<Turn | null> {
  const [row] = await db.select().from(turn).where(eq(turn.id, id)).limit(1);
  return row ?? null;
}

// Most-recent turns within a conversation. The conversation/tutor agent context is scoped per conversation so topics do not bleed across.
export async function getRecentTurnsForConversation(
  conversationId: string,
  limit = 6,
): Promise<Turn[]> {
  const rows = await db
    .select()
    .from(turn)
    .where(eq(turn.conversationId, conversationId))
    .orderBy(desc(turn.createdAt), desc(turn.id))
    .limit(limit);
  return rows.reverse(); // chronological order — more natural to feed into prompts
}

// The "user line" for a turn in history: for native-language/mixed-language turns (those with an expression_gap),
// use the tutor's idiomatic target-language translation so the conversation continues coherently in the target language; otherwise use the raw input.
function userLineForHistory(t: Turn): string {
  const visible = visibleTurnInput(t);
  if (effectiveTurnOrigin(t) !== "user_authored") return visible;
  const { analysis } = parseTurnFeedback(t.analysisJson);
  const target = analysis?.expression_gap?.target_expression?.trim();
  return target || visible;
}

// Format a set of turns (passed in chronological order) into history text usable by both the conversation and tutor agents.
export function formatTurns(turns: Turn[]): string {
  return turns
    .map((t) => {
      const user = userLineForHistory(t).trim();
      return user
        ? `User: ${user}\nPartner: ${t.reply}`
        : `Partner: ${t.reply}`;
    })
    .join("\n\n");
}

// Structured history for the reply agents: the conversation/lesson partner sees
// real alternating user/assistant turns (see buildHistoryMessages) instead of the
// flattened transcript above, so it doesn't lose track of whose turn it is.
export function toHistoryTurns(turns: Turn[]): HistoryTurn[] {
  return turns.map((t) => ({
    user: userLineForHistory(t).trim(),
    reply: t.reply,
  }));
}

// Fetch all verbatim turns after the "watermark" for a conversation (chronological order). afterId = summary_through_id:
// the last turn folded into the summary. null = not yet compressed, returns all. The auto-compressing conversation agent
// assembles context from "summary + these verbatim turns" (see orchestrator / summary-runner).
export async function getTurnsAfterId(
  conversationId: string,
  afterId: string | null,
): Promise<Turn[]> {
  // Off-record turns (/btw) are never included in context: filtered out uniformly at the SQL level here.
  const all = () =>
    db
      .select()
      .from(turn)
      .where(
        and(
          eq(turn.conversationId, conversationId),
          eq(turn.excludeFromContext, 0),
        ),
      )
      .orderBy(asc(turn.createdAt), asc(turn.id));
  if (!afterId) return all();

  const [mark] = await db
    .select({ createdAt: turn.createdAt })
    .from(turn)
    .where(
      and(
        eq(turn.id, afterId),
        eq(turn.conversationId, conversationId),
        eq(turn.excludeFromContext, 0),
      ),
    )
    .limit(1);
  if (!mark) return all(); // The watermark turn no longer exists → fall back to all, safe.

  // createdAt alone is not a total order: multiple exchanges can be committed
  // in the same millisecond. Match the same (createdAt, id) ordering used by
  // every conversation read so neither an earlier sibling nor the watermark is
  // repeated after the summary.
  return db
    .select()
    .from(turn)
    .where(
      and(
        eq(turn.conversationId, conversationId),
        eq(turn.excludeFromContext, 0),
        or(
          gt(turn.createdAt, mark.createdAt),
          and(eq(turn.createdAt, mark.createdAt), gt(turn.id, afterId)),
        ),
      ),
    )
    .orderBy(asc(turn.createdAt), asc(turn.id));
}

// Comprehension signal: incremented by 1 when the user taps "explain" / "bilingual reading" on a reply
// (only user-initiated actions; auto-expanded bilingual does not count). Atomic increment, best-effort — one missed count does not affect the main flow.
export async function incrementExplainCount(id: string): Promise<void> {
  await db
    .update(turn)
    .set({ explainCount: sql`${turn.explainCount} + 1` })
    .where(eq(turn.id, id));
}

export async function incrementBilingualCount(id: string): Promise<void> {
  await db
    .update(turn)
    .set({ bilingualCount: sql`${turn.bilingualCount} + 1` })
    .where(eq(turn.id, id));
}

export async function getTurnCount(): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(turn)
    .where(isNull(turn.copiedFromTurnId));
  return row?.n ?? 0;
}
