import { sanitizeHint, splitHintParts } from "../agents/input-hints";
import {
  generateReplyIdeas,
  type ReplyIdeasContext,
  type ReplyIdeasGuide,
  ReplyIdeasGuideSchema,
} from "../agents/reply-ideas";
import { getProvider } from "../config";
import { getAppState, setAppState } from "../db/app-state";
import { getConversationModelOverride } from "../db/conversations";
import { getReviewDueList, getWeakList } from "../db/mastery";
import { getTurnsAfterId, visibleTurnInput } from "../db/turns";
import { staticT } from "../i18n";
import { profileSliceForConversation, readProfile } from "../profile/profile";
import {
  inputHintContextFingerprint,
  loadConversationForCurrentLanguage,
  MissingApiKeyError,
  tailTurnsByCountAndChars,
} from "./shared";
import { loadCachedInputHints } from "./topics-and-hints";

const REPLY_IDEAS_CACHE_VERSION = 1;
const REPLY_IDEAS_CACHE_PREFIX = "replyIdeas:";
const RECENT_TURN_LIMIT = 8;
const RECENT_CHAR_BUDGET = 5_000;

interface ReplyIdeasCacheEnvelope {
  version: typeof REPLY_IDEAS_CACHE_VERSION;
  generationId: string;
  generatedAt: number;
  conversationId: string;
  throughTurnId: string;
  anchorHint: string;
  inputHintFingerprint: string;
  contextFingerprint: string;
  guide: ReplyIdeasGuide;
}

interface ReplyIdeasCacheExpectation {
  conversationId: string;
  throughTurnId: string;
  anchorHint: string;
  inputHintFingerprint: string;
  contextFingerprint: string;
}

interface PreparedReplyIdeasRequest {
  conversationId: string;
  throughTurnId: string;
  anchorHint: string;
  inputHintFingerprint: string;
  contextFingerprint: string;
  context: ReplyIdeasContext;
  provider: Awaited<ReturnType<typeof getProvider>>;
}

const inFlight = new Map<string, Promise<ReplyIdeasGuide>>();
const latestRequestTokens = new Map<string, string>();

function stableFingerprint(value: unknown): string {
  const input = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `v${REPLY_IDEAS_CACHE_VERSION}:${(hash >>> 0).toString(16)}`;
}

export function decodeReplyIdeasCache(
  raw: string | null,
  expected: ReplyIdeasCacheExpectation,
): ReplyIdeasGuide | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ReplyIdeasCacheEnvelope>;
    if (
      parsed.version !== REPLY_IDEAS_CACHE_VERSION ||
      parsed.conversationId !== expected.conversationId ||
      parsed.throughTurnId !== expected.throughTurnId ||
      parsed.anchorHint !== expected.anchorHint ||
      parsed.inputHintFingerprint !== expected.inputHintFingerprint ||
      parsed.contextFingerprint !== expected.contextFingerprint
    ) {
      return null;
    }
    const guide = ReplyIdeasGuideSchema.safeParse(parsed.guide);
    return guide.success ? guide.data : null;
  } catch {
    return null;
  }
}

async function prepareReplyIdeasRequest(
  conversationId: string,
  rawAnchorHint: string,
): Promise<PreparedReplyIdeasRequest> {
  const anchorHint = sanitizeHint(rawAnchorHint);
  if (!anchorHint) throw new Error(staticT("replyIdeas.unavailable"));

  const { conversation, config } =
    await loadConversationForCurrentLanguage(conversationId);
  const modelOverride = getConversationModelOverride(conversation);
  const [turns, profileMd, dueReview, weakItems] = await Promise.all([
    getTurnsAfterId(conversationId, null),
    readProfile(config),
    getReviewDueList(5, config.targetLanguage),
    getWeakList(8, config.targetLanguage),
  ]);
  const throughTurnId = turns[turns.length - 1]?.id;
  const latestReply = turns[turns.length - 1]?.reply ?? "";
  if (!throughTurnId || !latestReply.trim()) {
    throw new Error(staticT("replyIdeas.unavailable"));
  }
  const inputHintFingerprint = inputHintContextFingerprint({
    throughTurnId,
    latestReply,
    targetLanguage: config.targetLanguage,
    nativeLanguage: config.nativeLanguage,
    level: config.level,
  });
  // The panel anchor must be the compact hint cached for this exact
  // conversation watermark. Validate before resolving a provider or sending
  // any context so a stale panel can never mix one conversation's hint with
  // another conversation's transcript.
  const currentHints = await loadCachedInputHints(
    conversationId,
    throughTurnId,
    inputHintFingerprint,
  );
  if (sanitizeHint(currentHints[0] ?? "") !== anchorHint) {
    throw new Error(staticT("replyIdeas.contextChanged"));
  }

  const recent = tailTurnsByCountAndChars(
    turns,
    RECENT_TURN_LIMIT,
    RECENT_CHAR_BUDGET,
  );
  const recentTurns: ReplyIdeasContext["recentTurns"] = [];
  for (const turn of recent) {
    const learner = visibleTurnInput(turn).trim();
    if (learner) recentTurns.push({ role: "user", content: learner });
    const partner = turn.reply.trim();
    if (partner) recentTurns.push({ role: "assistant", content: partner });
  }

  const dueKeys = new Set(dueReview.map((item) => item.key));
  const reviewItems = [
    ...dueReview,
    ...weakItems.filter((item) => !dueKeys.has(item.key)),
  ]
    .slice(0, 6)
    .map((item) => ({ label: item.label.trim() }))
    .filter((item) => item.label.length > 0);
  const learningProfile = profileSliceForConversation(profileMd).trim();
  const anchor = splitHintParts(anchorHint);
  const context: ReplyIdeasContext = {
    targetLanguage: config.targetLanguage,
    nativeLanguage: config.nativeLanguage,
    level: config.level,
    anchorHint: {
      cue: anchor.cue ?? "",
      opener: anchor.opener,
    },
    recentTurns,
    learningProfile,
    reviewItems,
  };
  const contextFingerprint = stableFingerprint({
    conversationId,
    throughTurnId,
    anchorHint,
    modelSelection: modelOverride ?? {
      providerType: config.providerType,
      model: config.providers[config.providerType].model,
    },
    context,
  });
  const provider = await getProvider(modelOverride);

  return {
    conversationId,
    throughTurnId,
    anchorHint,
    inputHintFingerprint,
    contextFingerprint,
    context,
    provider,
  };
}

export async function getReplyIdeasForConversation(
  conversationId: string,
  anchorHint: string,
  opts: { reuseCached?: boolean } = {},
): Promise<ReplyIdeasGuide> {
  let request = await prepareReplyIdeasRequest(conversationId, anchorHint);
  const cacheKey = REPLY_IDEAS_CACHE_PREFIX + conversationId;
  let flightKey = `${conversationId}:${request.contextFingerprint}`;
  let existing = inFlight.get(flightKey);
  if (existing) return existing;
  if (opts.reuseCached !== false) {
    const cached = decodeReplyIdeasCache(await getAppState(cacheKey), request);
    if (cached) {
      // The app-state read yields. Rebuild the complete bounded snapshot before
      // returning so a turn, profile, review queue, language, level, or model
      // change during that read cannot surface a stale guide.
      const current = await prepareReplyIdeasRequest(
        conversationId,
        anchorHint,
      );
      if (
        current.contextFingerprint === request.contextFingerprint &&
        current.inputHintFingerprint === request.inputHintFingerprint
      ) {
        return cached;
      }
      request = current;
      flightKey = `${conversationId}:${request.contextFingerprint}`;
    }
  }
  if (!request.provider) throw new MissingApiKeyError();

  // A flight may have started while this caller awaited the cache read.
  existing = inFlight.get(flightKey);
  if (existing) return existing;

  const requestToken = crypto.randomUUID();
  latestRequestTokens.set(cacheKey, requestToken);
  const generation = (async () => {
    const guide = await generateReplyIdeas(
      request.provider as NonNullable<typeof request.provider>,
      request.context,
    );
    // Rebuild the bounded local context before committing. This catches not
    // only a new turn/hint, but also language, level, profile, review, or model
    // changes that occurred while the provider was generating.
    const current = await prepareReplyIdeasRequest(conversationId, anchorHint);
    if (
      latestRequestTokens.get(cacheKey) !== requestToken ||
      current.contextFingerprint !== request.contextFingerprint
    ) {
      throw new Error(staticT("replyIdeas.contextChanged"));
    }
    const envelope: ReplyIdeasCacheEnvelope = {
      version: REPLY_IDEAS_CACHE_VERSION,
      generationId: crypto.randomUUID(),
      generatedAt: Date.now(),
      conversationId,
      throughTurnId: request.throughTurnId,
      anchorHint: request.anchorHint,
      inputHintFingerprint: request.inputHintFingerprint,
      contextFingerprint: request.contextFingerprint,
      guide,
    };
    await setAppState(cacheKey, JSON.stringify(envelope));
    return guide;
  })();
  inFlight.set(flightKey, generation);
  try {
    return await generation;
  } finally {
    if (inFlight.get(flightKey) === generation) inFlight.delete(flightKey);
    if (latestRequestTokens.get(cacheKey) === requestToken) {
      latestRequestTokens.delete(cacheKey);
    }
  }
}

export const REPLY_IDEAS_APP_STATE_PREFIX = REPLY_IDEAS_CACHE_PREFIX;
