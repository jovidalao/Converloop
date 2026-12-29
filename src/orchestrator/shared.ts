import type { TutorAnalysis } from "../agents/schema";
import { type AppConfig, loadConfig } from "../config";
import {
  type AgentModifiers,
  type ConversationMeta,
  getConversation,
  getSummary,
} from "../db/conversations";
import {
  getComfortableList,
  getMasteryKeyHints,
  getReviewDueList,
  getWeakList,
} from "../db/mastery";
import {
  ensureLegacyConversationLanguageScope,
  normalizeMasteryLanguageScope,
} from "../db/mastery-scope";
import { getProficiencySnapshot } from "../db/proficiency";
import { getTurnsAfterId } from "../db/turns";
import type { DrillRenderExtras } from "../drills/render";
import { getDrill } from "../drills/store";
import type { ResolvedDrill } from "../drills/types";
import { staticT } from "../i18n";
import { estimateTokens } from "../lib/tokens";
import { readProfile } from "../profile/profile";
import type { ConversationCallbacks } from "../runtime";

// Callback shape is defined centrally in runtime (ConversationCallbacks); this alias export preserves existing references.
export type TurnCallbacks = ConversationCallbacks;

export interface TurnResult {
  reply: string;
  analysis: TutorAnalysis | null;
}

export class MissingApiKeyError extends Error {
  constructor() {
    super(staticT("errors.missingApiKey"));
    this.name = "MissingApiKeyError";
  }
}

export function conversationUsesTargetLanguage(
  conversationScope: string,
  targetLanguage: string,
): boolean {
  const expected = normalizeMasteryLanguageScope(targetLanguage);
  return (
    expected.length > 0 &&
    normalizeMasteryLanguageScope(conversationScope) === expected
  );
}

/**
 * Capture one authoritative language context before a model call or learning
 * write. Existing conversations are intentionally read-only after the global
 * target language changes: the stored BCP-47 scope is enough to prevent mixed
 * evidence, but not enough to reconstruct every original display-language and
 * profile setting safely.
 */
export async function loadConversationForCurrentLanguage(
  conversationId: string,
): Promise<{ conversation: ConversationMeta | null; config: AppConfig }> {
  // Also waits for the boot settings-mirror barrier before reading config.
  await ensureLegacyConversationLanguageScope();
  const config = loadConfig();
  const conversation = await getConversation(conversationId);
  if (
    conversation &&
    !conversationUsesTargetLanguage(
      conversation.targetLanguage,
      config.targetLanguage,
    )
  ) {
    throw new Error(staticT("errors.conversationLanguageChanged"));
  }
  return { conversation, config };
}

// Cache of generated input hints, keyed per conversation. Stored in app_state (SQLite) so
// hints survive switching away and reopening the conversation, and app restarts.
// throughTurnId is the last on-record turn at generation time (the watermark): hints reflect
// the conversation state after that turn, so a different last turn means the cache is stale.
// Written by turn-runner's runTurn (in-band [[HINT]] trailer) and read/written by
// topics-and-hints' generateInputHintsForConversation — shared here so both agree on the key/shape.
export const INPUT_HINTS_CACHE_PREFIX = "inputHints:";
export const INPUT_HINTS_CACHE_VERSION = 2;

export interface CachedInputHints {
  version: typeof INPUT_HINTS_CACHE_VERSION;
  generationId: string;
  throughTurnId: string | null;
  contextFingerprint: string;
  hints: string[];
}

export function inputHintContextFingerprint(input: {
  throughTurnId: string | null;
  latestReply: string;
  targetLanguage: string;
  nativeLanguage: string;
  level: string;
}): string {
  const value = JSON.stringify(input);
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `v${INPUT_HINTS_CACHE_VERSION}:${(hash >>> 0).toString(16)}`;
}

/**
 * Full context used only while the standalone input-hint model call is in
 * flight. The persisted cache deliberately keeps using the lightweight source
 * fingerprint above, so reading an already-valid in-band hint never needs to
 * load profile or mastery data.
 */
export interface InputHintGenerationContextFingerprintInput {
  sourceFingerprint: string;
  targetLanguage: string;
  nativeLanguage: string;
  level: string;
  recentHistory: string;
  profileSlice: string;
  pastMistakes: string;
  modelSelection: {
    providerType: string;
    model: string;
  };
}

export function inputHintGenerationContextFingerprint(
  input: InputHintGenerationContextFingerprintInput,
): string {
  const value = JSON.stringify(input);
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `standalone-v1:${(hash >>> 0).toString(16)}`;
}

// Resolve the drill behind a conversation's modifiers. Prompt prose (task/opening/setup guidance)
// comes from the LIVE drill row when it still exists — editing a drill updates its open sessions —
// while the mechanics enums (interaction/grading/mastery/…) stay frozen on the modifier snapshot so
// an in-flight session never changes shape mid-conversation. A deleted drill falls back entirely to
// the snapshot, so old conversations keep working.
export async function resolveDrill(
  mods: AgentModifiers,
): Promise<ResolvedDrill | undefined> {
  const marker = mods.drill;
  if (!marker) return undefined;
  // The editable sprint and preset roleplays share the scenario training ID.
  // Mixing the sprint's live prompts into a preset would switch roles every turn.
  if (marker.def?.sceneId) return marker;
  try {
    const live = await getDrill(marker.modeId);
    if (live) {
      return {
        modeId: marker.modeId,
        params: marker.params,
        targetLanguage: marker.targetLanguage,
        def: {
          ...marker.def,
          task: live.def.task,
          opening: live.def.opening,
          setupGuidance: live.def.setupGuidance,
        },
      };
    }
  } catch {
    // Store unavailable — snapshot below keeps the session alive.
  }
  return {
    modeId: marker.modeId,
    params: marker.params,
    def: marker.def,
    targetLanguage: marker.targetLanguage,
  };
}

export function drillLangExtras(config: AppConfig): DrillRenderExtras {
  return {
    nativeLanguage: config.nativeLanguage,
    targetLanguage: config.targetLanguage,
    level: config.level,
  };
}

export function tailTurnsByChars<
  T extends { userInput: string; reply: string },
>(turns: T[], charBudget: number): T[] {
  let used = 0;
  let start = turns.length;
  for (let i = turns.length - 1; i >= 0; i--) {
    const next = turns[i];
    const cost = next.userInput.length + next.reply.length + 32;
    if (used + cost > charBudget && start < turns.length) break;
    used += cost;
    start = i;
  }
  return turns.slice(start);
}

export function tailTurnsByCountAndChars<
  T extends { userInput: string; reply: string },
>(turns: T[], maxTurns: number, charBudget: number): T[] {
  return tailTurnsByChars(turns, charBudget).slice(-maxTurns);
}

// Shared per-turn data fetching for runTurn and startDerivedConversation: summary + global mastery table + profile,
// fetched once in parallel (all independent, avoids stacking latency). Per-caller rankMasteryItemsForInput
// (whose query/context differs between hot path and derived opening) is handled by each caller.
export async function loadTurnContextData(
  conversationId: string,
  config: AppConfig,
) {
  const [
    summaryData,
    weakListRaw,
    profileMd,
    comfortableItemsRaw,
    reviewItemsRaw,
    proficiency,
    keyHints,
  ] = await Promise.all([
    getSummary(conversationId),
    getWeakList(15, config.targetLanguage),
    readProfile(config),
    getComfortableList(8, config.targetLanguage),
    getReviewDueList(5, config.targetLanguage),
    getProficiencySnapshot(20, config.targetLanguage),
    getMasteryKeyHints(40, config.targetLanguage),
  ]);
  const verbatimTurns = await getTurnsAfterId(
    conversationId,
    summaryData.throughId,
  );
  return {
    summaryData,
    weakListRaw,
    profileMd,
    comfortableItemsRaw,
    reviewItemsRaw,
    proficiency,
    keyHints,
    verbatimTurns,
  };
}

// Token estimate for the "non-history dynamic block" used by the auto-compression watermark: profile slice + mastered scaffold + review candidates.
export function estimateNonHistoryTokens(
  profileSlice: string,
  comfortableItems: {
    label: string;
    example?: string | null;
    notes?: string | null;
  }[],
  reviewItems: {
    label: string;
    example?: string | null;
    notes?: string | null;
  }[],
): number {
  const listText = (
    items: { label: string; example?: string | null; notes?: string | null }[],
  ) =>
    items
      .map((r) => `${r.label} ${r.example ?? ""} ${r.notes ?? ""}`)
      .join("\n");
  return (
    estimateTokens(profileSlice) +
    estimateTokens(listText(comfortableItems)) +
    estimateTokens(listText(reviewItems))
  );
}
