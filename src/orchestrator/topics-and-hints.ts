import { generateConversationTopics } from "../agents/conversation-topics";
import {
  cleanInputHintForDisplay,
  generateInputHints,
  type InputHintsContext,
} from "../agents/input-hints";
import { generateQuickfireTopics } from "../agents/quickfire-topics";
import {
  type AppConfig,
  getProvider,
  loadConfig,
  type ProviderSelection,
} from "../config";
import { getAppState, setAppState } from "../db/app-state";
import {
  type ConversationMeta,
  getConversationModelOverride,
} from "../db/conversations";
import { getReviewDueList, getWeakList } from "../db/mastery";
import type { Turn } from "../db/schema";
import { formatTurns, getTurnsAfterId } from "../db/turns";
import { staticT } from "../i18n";
import { emitAppEvent } from "../lib/app-events";
import { profileSliceForConversation, readProfile } from "../profile/profile";
import { extractSectionBlock } from "../profile/sanity";
import {
  type CachedInputHints,
  INPUT_HINTS_CACHE_PREFIX,
  INPUT_HINTS_CACHE_VERSION,
  inputHintContextFingerprint,
  inputHintGenerationContextFingerprint,
  loadConversationForCurrentLanguage,
  MissingApiKeyError,
  tailTurnsByChars,
} from "./shared";

const inputHintFlights = new Map<string, Promise<string[]>>();

interface PreparedInputHintGeneration {
  throughTurnId: string | null;
  sourceFingerprint: string;
  generationContextFingerprint: string;
  modelSelection: ProviderSelection;
  promptContext: InputHintsContext;
}

async function prepareInputHintSource(conversationId: string): Promise<{
  throughTurnId: string | null;
  sourceFingerprint: string;
}> {
  const { config } = await loadConversationForCurrentLanguage(conversationId);
  const turns = await getTurnsAfterId(conversationId, null);
  return inputHintSourceFingerprint(turns, config);
}

function inputHintSourceFingerprint(
  turns: Turn[],
  config: AppConfig,
): { throughTurnId: string | null; sourceFingerprint: string } {
  const throughTurnId = turns[turns.length - 1]?.id ?? null;
  return {
    throughTurnId,
    sourceFingerprint: inputHintContextFingerprint({
      throughTurnId,
      latestReply: turns[turns.length - 1]?.reply ?? "",
      targetLanguage: config.targetLanguage,
      nativeLanguage: config.nativeLanguage,
      level: config.level,
    }),
  };
}

function effectiveInputHintModelSelection(
  conversation: ConversationMeta | null,
  config: AppConfig,
): ProviderSelection {
  return (
    getConversationModelOverride(conversation) ?? {
      providerType: config.providerType,
      model: config.providers[config.providerType].model,
    }
  );
}

async function prepareInputHintGeneration(
  conversationId: string,
): Promise<PreparedInputHintGeneration> {
  const { conversation, config } =
    await loadConversationForCurrentLanguage(conversationId);
  const [turns, profileMd, dueReview, weakList] = await Promise.all([
    getTurnsAfterId(conversationId, null),
    readProfile(config),
    getReviewDueList(5, config.targetLanguage),
    getWeakList(8, config.targetLanguage),
  ]);
  const { throughTurnId, sourceFingerprint } = inputHintSourceFingerprint(
    turns,
    config,
  );
  const recentHistory = formatTurns(tailTurnsByChars(turns, 4000));
  const dueKeys = new Set(dueReview.map((item) => item.key));
  const reviewLabels = [
    ...dueReview,
    ...weakList.filter((item) => !dueKeys.has(item.key)),
  ]
    .slice(0, 8)
    .map((item) => item.label.trim())
    .filter(Boolean);
  const promptContext: InputHintsContext = {
    targetLanguage: config.targetLanguage,
    nativeLanguage: config.nativeLanguage,
    level: config.level,
    recentHistory,
    profileSlice: profileSliceForConversation(profileMd).trim(),
    pastMistakes: reviewLabels.map((label) => `- ${label}`).join("\n"),
  };
  const modelSelection = effectiveInputHintModelSelection(conversation, config);
  const generationContextFingerprint = inputHintGenerationContextFingerprint({
    sourceFingerprint,
    targetLanguage: promptContext.targetLanguage,
    nativeLanguage: promptContext.nativeLanguage,
    level: promptContext.level,
    recentHistory: promptContext.recentHistory,
    profileSlice: promptContext.profileSlice ?? "",
    pastMistakes: promptContext.pastMistakes ?? "",
    modelSelection,
  });
  return {
    throughTurnId,
    sourceFingerprint,
    generationContextFingerprint,
    modelSelection,
    promptContext,
  };
}

// Load cached hints for a conversation, but only if they were generated for the current
// last-turn watermark. Returns [] on miss/stale/corrupt so callers can regenerate.
export function decodeInputHintCache(
  raw: string | null,
  throughTurnId: string | null,
  contextFingerprint: string,
): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as CachedInputHints;
    if (
      parsed.version === INPUT_HINTS_CACHE_VERSION &&
      parsed.throughTurnId === throughTurnId &&
      parsed.contextFingerprint === contextFingerprint &&
      Array.isArray(parsed.hints)
    ) {
      return parsed.hints
        .filter((hint): hint is string => typeof hint === "string")
        .map(cleanInputHintForDisplay)
        .filter((hint) => hint.length > 0);
    }
  } catch {
    // Corrupt cache entry — treat as a miss.
  }
  return [];
}

export async function loadCachedInputHints(
  conversationId: string,
  throughTurnId: string | null,
  contextFingerprint: string,
): Promise<string[]> {
  return decodeInputHintCache(
    await getAppState(INPUT_HINTS_CACHE_PREFIX + conversationId),
    throughTurnId,
    contextFingerprint,
  );
}

// Generate short coaching hints for the next user reply based on recent conversation history,
// and cache them keyed by the conversation's last-turn watermark.
// reuseCached: return the cached hint when it matches the current watermark instead of
// regenerating — the post-reply path passes this so an in-band [[HINT]] trailer (cached by
// runTurn) makes the standalone fallback call unnecessary. Manual regenerate omits it.
// Returns an empty array on any error so callers can silently degrade.
export async function generateInputHintsForConversation(
  conversationId: string,
  opts: { reuseCached?: boolean; throwOnError?: boolean } = {},
): Promise<string[]> {
  try {
    const { throughTurnId, sourceFingerprint } =
      await prepareInputHintSource(conversationId);
    if (opts.reuseCached) {
      const cached = await loadCachedInputHints(
        conversationId,
        throughTurnId,
        sourceFingerprint,
      );
      if (cached.length > 0) {
        // The app-state read yields. Recheck only the cheap source snapshot so
        // a language, level, turn, or same-turn reply change during that wait
        // cannot return a now-stale cache entry. This intentionally does not
        // load profile or mastery data on the cache-hit path.
        const currentSource = await prepareInputHintSource(conversationId);
        if (currentSource.sourceFingerprint === sourceFingerprint)
          return cached;
      }
    }

    // A cache miss is the boundary where the heavier prompt context becomes
    // necessary. Re-read it as one authoritative snapshot: the lightweight
    // cache lookup above may itself have yielded while the conversation,
    // profile, review queue, or model selection changed.
    const request = await prepareInputHintGeneration(conversationId);
    const flightKey = `${conversationId}:${request.generationContextFingerprint}`;
    const existing = inputHintFlights.get(flightKey);
    if (existing) return await existing;

    const generation = (async () => {
      const provider = await getProvider(request.modelSelection);
      if (!provider) throw new MissingApiKeyError();
      const hints = await generateInputHints(provider, request.promptContext);
      if (hints.length === 0) return [];

      const current = await prepareInputHintGeneration(conversationId);
      if (
        current.generationContextFingerprint !==
        request.generationContextFingerprint
      ) {
        throw new Error(staticT("replyIdeas.contextChanged"));
      }
      await setAppState(
        INPUT_HINTS_CACHE_PREFIX + conversationId,
        JSON.stringify({
          version: INPUT_HINTS_CACHE_VERSION,
          generationId: crypto.randomUUID(),
          throughTurnId: request.throughTurnId,
          contextFingerprint: request.sourceFingerprint,
          hints,
        } satisfies CachedInputHints),
      );
      emitAppEvent("input-hints-changed", { conversationId });
      return hints;
    })();
    inputHintFlights.set(flightKey, generation);
    try {
      return await generation;
    } finally {
      if (inputHintFlights.get(flightKey) === generation) {
        inputHintFlights.delete(flightKey);
      }
    }
  } catch (error) {
    if (opts.throwOnError) throw error;
    return [];
  }
}

// Topic recommendations are global learning-state projections, never conversation-history projections. The cache is
// versioned and signed with its minimal learning context so a language/profile/mastery change invalidates it without
// sending conversation titles or raw turns to a model. Same-context expired entries are returned as stale so the UI
// can keep them visible while refreshing in the background.
const QUICKFIRE_TOPICS_CACHE_KEY = "quickfireTopics";
const CONVERSATION_TOPICS_CACHE_KEY = "conversationTopics";
const TOPIC_CACHE_VERSION = 2;
const TOPIC_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

export interface TopicCacheResult {
  topics: string[];
  stale: boolean;
}

interface TopicCacheEnvelope {
  version: typeof TOPIC_CACHE_VERSION;
  generatedAt: number;
  signature: string;
  topics: string[];
}

interface RecommendationLearningContext {
  targetLanguage: string;
  nativeLanguage: string;
  level: string;
  learningGoals: string[];
  practicePreferences: string[];
  weakItems: string[];
  dueItems: string[];
}

function compactLearningText(value: string, maxChars = 160): string {
  return value.normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, maxChars);
}

export function profileLearningEntries(md: string, title: string): string[] {
  const block = extractSectionBlock(md, title);
  if (!block) return [];
  const seen = new Set<string>();
  const entries: string[] = [];
  for (const raw of block.split(/\r?\n/).slice(1)) {
    if (/^\s*#{1,6}\s+/.test(raw)) continue;
    const value = compactLearningText(
      raw.replace(/^\s*(?:[-*•]+|\d+[.)])\s*/, ""),
    );
    if (!value || value === "-") continue;
    const key = value.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(value);
    if (entries.length >= 8) break;
  }
  return entries;
}

function stableSignature(value: unknown): string {
  const input = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `v${TOPIC_CACHE_VERSION}:${(hash >>> 0).toString(16)}`;
}

async function recommendationLearningContext(): Promise<RecommendationLearningContext> {
  const config = loadConfig();
  const [profileMd, weakList, dueReview] = await Promise.all([
    readProfile(config),
    getWeakList(12, config.targetLanguage),
    getReviewDueList(12, config.targetLanguage),
  ]);
  return {
    targetLanguage: compactLearningText(config.targetLanguage, 80),
    nativeLanguage: compactLearningText(config.nativeLanguage, 80),
    level: compactLearningText(config.level, 80),
    learningGoals: profileLearningEntries(profileMd, "Learning goals"),
    practicePreferences: profileLearningEntries(
      profileMd,
      "Practice preferences",
    ),
    weakItems: weakList
      .map((item) => compactLearningText(item.label))
      .filter(Boolean),
    dueItems: dueReview
      .map((item) => compactLearningText(item.label))
      .filter(Boolean),
  };
}

function cacheSignature(
  context: RecommendationLearningContext,
  mode: "conversation" | "quickfire" | "drill",
  drill?: { id: string; guidance: string },
): string {
  return stableSignature({
    mode,
    context,
    drill: drill
      ? {
          id: compactLearningText(drill.id, 160),
          guidance: compactLearningText(drill.guidance, 1200),
        }
      : null,
  });
}

export function decodeTopicCache(
  raw: string | null,
  signature: string,
  now = Date.now(),
): TopicCacheResult {
  if (!raw) return { topics: [], stale: true };
  try {
    const parsed = JSON.parse(raw) as Partial<TopicCacheEnvelope>;
    if (
      parsed.version !== TOPIC_CACHE_VERSION ||
      parsed.signature !== signature ||
      typeof parsed.generatedAt !== "number" ||
      !Array.isArray(parsed.topics) ||
      !parsed.topics.every((topic) => typeof topic === "string")
    ) {
      return { topics: [], stale: true };
    }
    return {
      topics: parsed.topics,
      stale: now - parsed.generatedAt >= TOPIC_CACHE_TTL_MS,
    };
  } catch {
    // Corrupt cache entry — treat as a miss.
  }
  return { topics: [], stale: true };
}

async function loadCachedTopics(
  key: string,
  signature: string,
  now = Date.now(),
): Promise<TopicCacheResult> {
  return decodeTopicCache(await getAppState(key), signature, now);
}

async function storeCachedTopics(
  key: string,
  signature: string,
  topics: string[],
): Promise<void> {
  const envelope: TopicCacheEnvelope = {
    version: TOPIC_CACHE_VERSION,
    generatedAt: Date.now(),
    signature,
    topics,
  };
  await setAppState(key, JSON.stringify(envelope));
}

export async function loadCachedQuickfireTopics(): Promise<TopicCacheResult> {
  const context = await recommendationLearningContext();
  return loadCachedTopics(
    QUICKFIRE_TOPICS_CACHE_KEY,
    cacheSignature(context, "quickfire"),
  );
}

// Generate umbrella scenarios for the rapid-fire Q&A start page from the learner's records: weak mastery items,
// profile, and recent conversation topics (with everyday corner cases when records are thin). Always generates — the
// start page only calls this on a cold cache or an explicit Regenerate (opts.avoid) — then caches the result so the
// next open reuses it without a model call. Never throws — returns an empty list on failure so the start page degrades
// to the cached set (or type-your-own).
export async function recommendQuickfireTopics(opts?: {
  avoid?: string[];
  throwOnError?: boolean;
}): Promise<string[]> {
  const avoid = opts?.avoid ?? [];
  const provider = await getProvider();
  if (!provider) {
    if (opts?.throwOnError) throw new MissingApiKeyError();
    return [];
  }

  try {
    const context = await recommendationLearningContext();
    const signature = cacheSignature(context, "quickfire");

    let usedFallback = false;
    const topics = await generateQuickfireTopics(
      provider,
      {
        ...context,
        avoid,
      },
      (info) => {
        usedFallback = info.usedFallback;
      },
    );
    // Cache only a genuine model result — never the hardcoded fallback, so a transient failure retries next time
    // rather than pinning the fallback list.
    if (topics.length > 0 && !usedFallback) {
      await storeCachedTopics(QUICKFIRE_TOPICS_CACHE_KEY, signature, topics);
    }
    return topics;
  } catch (error) {
    if (opts?.throwOnError) throw error;
    return [];
  }
}

export async function loadCachedConversationTopics(): Promise<TopicCacheResult> {
  const context = await recommendationLearningContext();
  return loadCachedTopics(
    CONVERSATION_TOPICS_CACHE_KEY,
    cacheSignature(context, "conversation"),
  );
}

// Per-drill chip cache for drills that customize their recommender via a # Setup section (drills
// without guidance share the general conversation-topics cache).
const DRILL_TOPICS_CACHE_PREFIX = "drillTopics:";

export async function loadCachedDrillTopics(
  drillId: string,
  guidance: string,
): Promise<TopicCacheResult> {
  const context = await recommendationLearningContext();
  const drill = { id: drillId, guidance };
  return loadCachedTopics(
    DRILL_TOPICS_CACHE_PREFIX + drillId,
    cacheSignature(context, "drill", drill),
  );
}

// Generate conversation topics for the new-chat start page from the learner's profile and recent conversation topics
// (with broadly relatable everyday topics when records are thin). Mirrors recommendQuickfireTopics: always generates —
// the start page only calls this on a cold cache or an explicit Regenerate (opts.avoid) — then caches the result so
// the next open reuses it without a model call. Never throws — returns an empty list on failure so the start page
// degrades to the cached set (or type-your-own).
export async function recommendConversationTopics(opts?: {
  avoid?: string[];
  throwOnError?: boolean;
  /** Drill start pages: the drill's # Setup guidance; results cache per drill instead of globally. */
  drill?: { id: string; guidance: string };
}): Promise<string[]> {
  const avoid = opts?.avoid ?? [];
  const provider = await getProvider();
  if (!provider) {
    if (opts?.throwOnError) throw new MissingApiKeyError();
    return [];
  }

  try {
    const context = await recommendationLearningContext();
    const cacheMode = opts?.drill ? "drill" : "conversation";
    const signature = cacheSignature(context, cacheMode, opts?.drill);

    let usedFallback = false;
    const topics = await generateConversationTopics(
      provider,
      {
        ...context,
        avoid,
        drillGuidance: opts?.drill?.guidance,
      },
      (info) => {
        usedFallback = info.usedFallback;
      },
    );
    if (topics.length > 0 && !usedFallback) {
      await storeCachedTopics(
        opts?.drill
          ? DRILL_TOPICS_CACHE_PREFIX + opts.drill.id
          : CONVERSATION_TOPICS_CACHE_KEY,
        signature,
        topics,
      );
    }
    return topics;
  } catch (error) {
    if (opts?.throwOnError) throw error;
    return [];
  }
}
