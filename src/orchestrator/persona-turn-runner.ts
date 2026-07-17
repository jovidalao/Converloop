import type { PersonaConversationIdentity } from "../agents/conversation";
import { routePersonaTurn } from "../agents/group-router";
import { sanitizeHint } from "../agents/input-hints";
import { getProvider, loadConfig } from "../config";
import { setAppState } from "../db/app-state";
import {
  getConversation,
  getConversationModelOverride,
  getSummary,
  parseAgentModifiers,
} from "../db/conversations";
import {
  getComfortableList,
  getMasteryKeyHints,
  getReviewDueList,
  getWeakList,
} from "../db/mastery";
import {
  appendPersonaMessage,
  getPersonaExchangeIdentity,
  getPersonaMessagesAfterTurn,
  getPersonaMessagesForConversation,
  listResolvedConversationParticipants,
  namedPersonaTranscript,
  persistPersonaExchange,
  replacePersonaReplies,
} from "../db/persona-chat";
import { getProficiencySnapshot } from "../db/proficiency";
import { formatTurns, getTurnsAfterId, toHistoryTurns } from "../db/turns";
import { runAbortableStream } from "../lib/abortable-stream";
import { emitAppEvent } from "../lib/app-events";
import { createHintDeltaGate, splitReplyTrailer } from "../lib/hint-trailer";
import { logError } from "../lib/log";
import { rankMasteryItemsForInput } from "../lib/mastery-relevance";
import { personaMemorySlice, readPersonaMemory } from "../persona/memory";
import { markPersonaMemoryDirty } from "../persona/memory-runner";
import {
  correctionPreferenceFlags,
  formatExperiencePreferences,
} from "../profile/preferences";
import { profileSliceForConversation, readProfile } from "../profile/profile";
import { maybeCompressPersonaConversation } from "../profile/summary-runner";
import {
  dispatchObservers,
  dispatchReply,
  type PracticeContext,
} from "../runtime";
import {
  type CachedInputHints,
  estimateNonHistoryTokens,
  INPUT_HINTS_CACHE_PREFIX,
  MissingApiKeyError,
  type TurnCallbacks,
  type TurnResult,
  tailTurnsByCountAndChars,
} from "./shared";

const TUTOR_HISTORY_TURNS = 8;
const TUTOR_HISTORY_CHARS = 3_200;
const GROUP_HISTORY_CHARS = 12_000;

interface PersonaTurnInputOptions {
  displayText?: string;
  openingInstruction?: string;
  offRecord?: boolean;
}

export function resolvePersonaTurnInput(
  userInput: string,
  opts: PersonaTurnInputOptions,
): {
  routeInput: string;
  learnerInput: string;
  openingInstruction: string | undefined;
  shouldGrade: boolean;
} {
  const openingInstruction = opts.openingInstruction?.trim() || undefined;
  const isPromptMacro = opts.displayText !== undefined;
  return {
    routeInput: openingInstruction ?? userInput,
    learnerInput: openingInstruction ? "" : userInput,
    openingInstruction:
      openingInstruction ?? (isPromptMacro ? userInput : undefined),
    shouldGrade: !openingInstruction && !isPromptMacro && !opts.offRecord,
  };
}

export function fixRegenerationRoute(
  routed: { primaryId: string; secondaryId: string | null },
  originalPrimaryId: string,
): { primaryId: string; secondaryId: string | null } {
  return {
    primaryId: originalPrimaryId,
    secondaryId:
      routed.primaryId === originalPrimaryId
        ? routed.secondaryId
        : routed.primaryId,
  };
}

export async function runPersonaReplyPlan(
  plan: { primaryId: string; secondaryId: string | null },
  deps: {
    reply: (
      personaId: string,
      role: { kind: "primary" } | { kind: "secondary"; primaryReply: string },
    ) => Promise<string>;
    persistPrimary: (reply: string) => Promise<void>;
    persistSecondary: (personaId: string, reply: string) => Promise<void>;
    onSecondaryError?: (error: unknown) => void;
  },
): Promise<{ primaryReply: string; secondaryReply: string | null }> {
  const primaryReply = await deps.reply(plan.primaryId, { kind: "primary" });
  await deps.persistPrimary(primaryReply);
  if (!plan.secondaryId) return { primaryReply, secondaryReply: null };
  try {
    const secondaryReply = await deps.reply(plan.secondaryId, {
      kind: "secondary",
      primaryReply,
    });
    if (secondaryReply.trim()) {
      await deps.persistSecondary(plan.secondaryId, secondaryReply);
      return { primaryReply, secondaryReply };
    }
  } catch (error) {
    deps.onSecondaryError?.(error);
  }
  return { primaryReply, secondaryReply: null };
}

function tailText(value: string, maxChars: number): string {
  return value.length <= maxChars ? value : value.slice(-maxChars);
}

export async function runPersonaTurn(
  userInput: string,
  conversationId: string,
  cb: TurnCallbacks,
  turnId?: string,
  opts: {
    displayText?: string;
    openingInstruction?: string;
    signal?: AbortSignal;
    redo?: boolean;
    regeneratePrimaryId?: string;
    offRecord?: boolean;
  } = {},
): Promise<TurnResult> {
  const conversation = await getConversation(conversationId);
  const provider = await getProvider(
    getConversationModelOverride(conversation),
  );
  if (!provider) throw new MissingApiKeyError();

  const config = loadConfig();
  const id = turnId ?? crypto.randomUUID();
  const turnInput = resolvePersonaTurnInput(userInput, opts);
  const isPromptMacro = opts.displayText !== undefined;
  const shouldGrade = turnInput.shouldGrade && !opts.regeneratePrimaryId;
  const participantsPromise =
    listResolvedConversationParticipants(conversationId);
  const messagesPromise = getPersonaMessagesForConversation(
    conversationId,
  ).then((messages) =>
    opts.regeneratePrimaryId
      ? messages.filter((message) => message.turnId !== id)
      : messages,
  );
  const summaryPromise = getSummary(conversationId);
  const profilePromise = readProfile(config);
  const comfortablePromise = getComfortableList();
  const reviewPromise = getReviewDueList();
  const proficiencyPromise = getProficiencySnapshot();
  const weakPromise = shouldGrade ? getWeakList() : Promise.resolve([]);
  const keyHintsPromise = shouldGrade
    ? getMasteryKeyHints()
    : Promise.resolve([]);

  const [participants, messages, summaryData, profileMd] = await Promise.all([
    participantsPromise,
    messagesPromise,
    summaryPromise,
    profilePromise,
  ]);
  if (participants.length === 0) {
    throw new Error("Persona conversation has no participants");
  }
  const names = Object.fromEntries(
    participants.map((participant) => [
      participant.personaAgentId,
      participant.persona.name,
    ]),
  );
  const lastSpoke = new Map<string, number>();
  for (const message of messages) {
    if (message.senderType === "persona" && message.personaAgentId) {
      lastSpoke.set(message.personaAgentId, message.sortOrder);
    }
  }
  const routed = await routePersonaTurn(provider, {
    userInput: turnInput.routeInput,
    members: participants.map((participant) => ({
      id: participant.personaAgentId,
      name: participant.persona.name,
      description: participant.persona.description,
      eligible: participant.leftAt == null && participant.muted !== 1,
      lastSpokeAt: lastSpoke.get(participant.personaAgentId) ?? null,
    })),
    recentTranscript: tailText(
      namedPersonaTranscript(messages, names, { forContext: true }),
      GROUP_HISTORY_CHARS,
    ),
  });
  const route = opts.regeneratePrimaryId
    ? fixRegenerationRoute(routed, opts.regeneratePrimaryId)
    : routed;

  const participantById = new Map(
    participants.map((participant) => [
      participant.personaAgentId,
      participant,
    ]),
  );
  const primaryParticipant = participantById.get(route.primaryId);
  const secondaryParticipant = route.secondaryId
    ? participantById.get(route.secondaryId)
    : null;
  if (!primaryParticipant || (route.secondaryId && !secondaryParticipant)) {
    throw new Error("Routed persona is unavailable");
  }

  const [verbatimTurns, contextMessages, primaryMemory, secondaryMemory] =
    await Promise.all([
      getTurnsAfterId(conversationId, summaryData.throughId).then((turns) =>
        opts.regeneratePrimaryId
          ? turns.filter((turn) => turn.id !== id)
          : turns,
      ),
      getPersonaMessagesAfterTurn(conversationId, summaryData.throughId).then(
        (messages) =>
          opts.regeneratePrimaryId
            ? messages.filter((message) => message.turnId !== id)
            : messages,
      ),
      readPersonaMemory(primaryParticipant.personaAgentId),
      secondaryParticipant
        ? readPersonaMemory(secondaryParticipant.personaAgentId)
        : Promise.resolve(""),
    ]);
  const isGroup = participants.length > 1;
  const namedHistory = isGroup
    ? tailText(
        namedPersonaTranscript(contextMessages, names, { forContext: true }),
        GROUP_HISTORY_CHARS,
      )
    : undefined;
  const tutorHistory = isGroup
    ? tailText(namedHistory ?? "", TUTOR_HISTORY_CHARS)
    : formatTurns(
        tailTurnsByCountAndChars(
          verbatimTurns,
          TUTOR_HISTORY_TURNS,
          TUTOR_HISTORY_CHARS,
        ),
      );
  const rankingHistory = namedHistory ?? formatTurns(verbatimTurns);
  const previousPartnerReply =
    [...contextMessages]
      .reverse()
      .find((message) => message.senderType === "persona")?.content ?? "";
  const learnerInput = turnInput.openingInstruction
    ? turnInput.learnerInput
    : isPromptMacro
      ? turnInput.learnerInput
      : routed.learnerInput;
  const rankingInput = turnInput.openingInstruction ?? learnerInput;
  const profileSlice = profileSliceForConversation(profileMd);
  const conversationPreferences = formatExperiencePreferences(
    profileMd,
    "conversation",
  );
  const tutorPreferences = formatExperiencePreferences(profileMd, "tutor");
  const tutorFlags = correctionPreferenceFlags(profileMd);
  const agentModifiers = parseAgentModifiers(
    conversation?.agentModifiersJson ?? null,
  );
  const [comfortableRaw, reviewRaw, proficiency] = await Promise.all([
    comfortablePromise,
    reviewPromise,
    proficiencyPromise,
  ]);
  const comfortableItems = rankMasteryItemsForInput(
    comfortableRaw,
    rankingInput,
    rankingHistory,
  );
  const reviewItems = rankMasteryItemsForInput(
    reviewRaw,
    rankingInput,
    rankingHistory,
  );
  const tutorMemoryContext = Promise.all([weakPromise, keyHintsPromise]).then(
    ([weakRaw, keyHints]) => ({
      weakList: rankMasteryItemsForInput(weakRaw, rankingInput, tutorHistory),
      keyHints,
    }),
  );
  void tutorMemoryContext.catch(() => {});

  let resolvePersisted!: (value: string) => void;
  let rejectPersisted!: (reason: unknown) => void;
  const turnPersisted = new Promise<string>((resolve, reject) => {
    resolvePersisted = resolve;
    rejectPersisted = reject;
  });
  void turnPersisted.catch(() => {});
  if (opts.regeneratePrimaryId) resolvePersisted(id);

  const toIdentity = (
    participant: typeof primaryParticipant,
    memory: string,
  ): PersonaConversationIdentity => ({
    id: participant.personaAgentId,
    name: participant.persona.name,
    description: participant.persona.description,
    prompt: participant.persona.prompt,
    accent: participant.persona.accent,
    register: participant.persona.register,
    conversationPace: participant.persona.conversationPace,
    relationshipMemory: personaMemorySlice(memory),
  });
  const groupMembers = isGroup
    ? participants
        .filter((participant) => participant.leftAt == null)
        .map(
          (participant) =>
            `${participant.persona.name} — ${participant.persona.description}${participant.muted === 1 ? " (observing, muted)" : ""}`,
        )
    : undefined;
  const baseCtx: PracticeContext = {
    kind: "practice",
    provider,
    conversationId,
    turnId: id,
    userInput: learnerInput,
    openingInstruction: turnInput.openingInstruction,
    langs: {
      nativeLanguage: config.nativeLanguage,
      targetLanguage: config.targetLanguage,
      level: config.level,
    },
    profileSlice,
    conversationPreferences,
    tutorPreferences,
    tutorFlags,
    summary: summaryData.summary ?? "",
    historyTurns: isGroup ? [] : toHistoryTurns(verbatimTurns),
    tutorHistory,
    previousPartnerReply,
    weakList: [],
    keyHints: [],
    tutorMemoryContext,
    comfortableItems,
    reviewItems,
    proficiency,
    agentModifiers,
    redoTurn: opts.redo,
    includeHintTrailer: config.inputHintsAuto && !opts.offRecord,
    callbacks: cb,
    turnPersisted,
    persona: toIdentity(primaryParticipant, primaryMemory),
    namedHistory,
    groupMembers,
  };

  if (shouldGrade && learnerInput.trim()) dispatchObservers(baseCtx);
  else cb.onAnalysis(null);

  let inlineHint = "";
  const result = await runPersonaReplyPlan(
    { primaryId: route.primaryId, secondaryId: route.secondaryId },
    {
      reply: async (personaId, role) => {
        const participant = participantById.get(personaId);
        if (!participant) throw new Error("Persona is unavailable");
        cb.onPersonaReplyStart?.(personaId);
        const secondary = role.kind === "secondary";
        const memory = secondary ? secondaryMemory : primaryMemory;
        const replyCtx: PracticeContext = {
          ...baseCtx,
          callbacks: secondary ? { ...cb, onContext: undefined } : cb,
          includeHintTrailer: secondary ? false : baseCtx.includeHintTrailer,
          persona: toIdentity(participant, memory),
          responseRole: secondary
            ? {
                kind: "secondary",
                primaryName: primaryParticipant.persona.name,
                primaryReply: role.primaryReply,
              }
            : undefined,
        };
        const onVisibleDelta = (delta: string) => {
          if (!secondary) cb.onReplyDelta(delta);
          cb.onPersonaReplyDelta?.(personaId, delta);
        };
        const raw = await runAbortableStream(
          (onDelta) => dispatchReply(replyCtx, onDelta),
          secondary ? onVisibleDelta : createHintDeltaGate(onVisibleDelta),
          opts.signal,
        );
        const split = secondary
          ? { visible: raw, hint: "" }
          : splitReplyTrailer(raw);
        if (!secondary && split.hint) inlineHint = sanitizeHint(split.hint);
        return split.visible;
      },
      persistPrimary: async (reply) => {
        try {
          if (opts.regeneratePrimaryId) {
            await replacePersonaReplies({
              conversationId,
              turnId: id,
              primaryPersonaId: route.primaryId,
              reply,
            });
          } else {
            await persistPersonaExchange({
              conversationId,
              turnId: id,
              userText: userInput,
              displayText: opts.displayText,
              primary: { personaId: route.primaryId, text: reply },
              excludeFromContext: opts.offRecord,
            });
          }
        } catch (error) {
          rejectPersisted(error);
          throw error;
        }
        resolvePersisted(id);
        cb.onPersonaReplyComplete?.(route.primaryId, reply);
      },
      persistSecondary: async (personaId, reply) => {
        await appendPersonaMessage({
          conversationId,
          turnId: id,
          personaId,
          text: reply,
        });
        cb.onPersonaReplyComplete?.(personaId, reply);
      },
      onSecondaryError: (error) => {
        logError("persona-turn", "Secondary persona reply failed", error);
        if (route.secondaryId) {
          cb.onPersonaReplyError?.(route.secondaryId, error);
        }
      },
    },
  ).catch((error) => {
    rejectPersisted(error);
    throw error;
  });

  cb.onReplyComplete?.(result.primaryReply);
  if (inlineHint) {
    try {
      await setAppState(
        INPUT_HINTS_CACHE_PREFIX + conversationId,
        JSON.stringify({
          throughTurnId: id,
          hints: [inlineHint],
        } satisfies CachedInputHints),
      );
      emitAppEvent("input-hints-changed", { conversationId });
    } catch (error) {
      logError("persona-turn", "In-band hint cache write failed", error);
    }
  }

  markPersonaMemoryDirty(conversationId);
  void maybeCompressPersonaConversation(
    conversationId,
    estimateNonHistoryTokens(profileSlice, comfortableItems, reviewItems),
  );
  return { reply: result.primaryReply, analysis: null };
}

export async function regeneratePersonaReply(
  conversationId: string,
  turnId: string,
  cb: TurnCallbacks,
): Promise<string> {
  const exchange = await getPersonaExchangeIdentity(conversationId, turnId);
  if (!exchange) throw new Error("Persona exchange not found");
  const result = await runPersonaTurn(
    exchange.userText,
    conversationId,
    cb,
    turnId,
    {
      displayText: exchange.displayText,
      regeneratePrimaryId: exchange.primaryPersonaId,
    },
  );
  return result.reply;
}
