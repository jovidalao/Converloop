import { converse } from "../agents/conversation";
import { sanitizeHint } from "../agents/input-hints";
import { getProvider, loadConfig } from "../config";
import { setAppState } from "../db/app-state";
import {
  completeDerivedConversation,
  failDerivedConversation,
  formatModifierInstructions,
  getConversation,
  getConversationModelOverride,
  getSummary,
  parseAgentModifiers,
  parseDictationReply,
} from "../db/conversations";
import { getLearningAgent } from "../db/learning-agents";
import {
  getComfortableList,
  getListeningFocusWords,
  getMasteryKeyHints,
  getReviewDueList,
  getWeakList,
} from "../db/mastery";
import type { EvidenceContextInput } from "../db/mastery-logic";
import { getProficiencySnapshot } from "../db/proficiency";
import type { TurnOrigin } from "../db/schema";
import {
  effectiveTurnOrigin,
  formatTurns,
  getTurn,
  getTurnsAfterId,
  persistTurn,
  toHistoryTurns,
  updateTurnReply,
  visibleTurnInput,
} from "../db/turns";
import { renderDrillInstructions, renderDrillOpening } from "../drills/render";
import { staticT } from "../i18n";
import { buildLearningDataContext } from "../learning-data";
import { runAbortableStream } from "../lib/abortable-stream";
import { emitAppEvent } from "../lib/app-events";
import { createHintDeltaGate, splitReplyTrailer } from "../lib/hint-trailer";
import { logError } from "../lib/log";
import { rankMasteryItemsForInput } from "../lib/mastery-relevance";
import { EMPTY_PROFICIENCY_SNAPSHOT } from "../lib/proficiency";
import { estimateTokens } from "../lib/tokens";
import { maybeRunMaintainer } from "../profile/maintainer-runner";
import {
  correctionPreferenceFlags,
  formatExperiencePreferences,
} from "../profile/preferences";
import { profileSliceForConversation, readProfile } from "../profile/profile";
import { maybeCompressConversation } from "../profile/summary-runner";
import {
  derivePendingAction,
  dispatchObservers,
  dispatchReply,
  dispatchTurnAnalysisObservers,
  getBuiltinAgentOverride,
  type LearningContext,
  type PracticeContext,
} from "../runtime";
import {
  type CachedInputHints,
  drillLangExtras,
  estimateNonHistoryTokens,
  INPUT_HINTS_CACHE_PREFIX,
  loadTurnContextData,
  MissingApiKeyError,
  resolveDrill,
  type TurnCallbacks,
  type TurnResult,
  tailTurnsByCountAndChars,
} from "./shared";

// The tutor only needs enough context to disambiguate the latest utterance; supply this many recent turns. All verbatim turns after the watermark go to the conversation agent.
const TUTOR_HISTORY_TURNS = 8;
const TUTOR_HISTORY_CHARS = 3200;

// Off-record slash turn (/btw): answer one standalone question with no chat/lesson history,
// no review weaving, no correction, and no future context footprint.
async function runStandaloneSideQuestion(
  userInput: string,
  conversationId: string,
  cb: TurnCallbacks,
  turnId?: string,
): Promise<TurnResult> {
  const conversation = await getConversation(conversationId);
  const provider = await getProvider(
    getConversationModelOverride(conversation),
  );
  if (!provider) throw new MissingApiKeyError();

  const config = loadConfig();
  const profileMd = await readProfile(config);
  const id = turnId ?? crypto.randomUUID();
  let resolvePersisted!: (value: string) => void;
  let rejectPersisted!: (reason: unknown) => void;
  const turnPersisted = new Promise<string>((resolve, reject) => {
    resolvePersisted = resolve;
    rejectPersisted = reject;
  });
  void turnPersisted.catch(() => {});

  const ctx: PracticeContext = {
    kind: "practice",
    provider,
    conversationId,
    turnId: id,
    userInput,
    langs: {
      nativeLanguage: config.nativeLanguage,
      targetLanguage: config.targetLanguage,
      level: config.level,
    },
    profileSlice: "",
    conversationPreferences: formatExperiencePreferences(
      profileMd,
      "conversation",
    ),
    tutorPreferences: "",
    tutorFlags: {
      ignoreCapitalizationIssues: false,
      ignorePunctuationIssues: false,
    },
    summary: "",
    historyTurns: [],
    tutorHistory: "",
    weakList: [],
    keyHints: [],
    comfortableItems: [],
    reviewItems: [],
    proficiency: await getProficiencySnapshot(),
    agentModifiers: {},
    callbacks: cb,
    standaloneQuestion: true,
    turnPersisted,
  };

  const replyPromise = dispatchReply(ctx, cb.onReplyDelta);
  cb.onAnalysis(null);

  let reply: string;
  try {
    reply = await replyPromise;
  } catch (e) {
    rejectPersisted(e);
    throw e;
  }

  try {
    await persistTurn(conversationId, userInput, reply, null, id, {
      excludeFromContext: true,
      origin: "user_authored",
    });
  } catch (e) {
    rejectPersisted(e); // persistence failed → observers abandon bookkeeping instead of awaiting forever
    throw e;
  }
  resolvePersisted(id);
  cb.onReplyComplete?.(reply);
  return { reply, analysis: null };
}

// End-to-end single turn: conversation ∥ tutor in parallel → streaming reply immediately, correction arrives later → accounting + persistence.
// A tutor crash does not affect the conversation (graceful degradation: analysis=null, mastery not updated this turn).
export async function runTurn(
  userInput: string,
  conversationId: string,
  cb: TurnCallbacks,
  turnId?: string,
  opts: {
    offRecord?: boolean;
    /** Stable source. runTurn accepts learner input and prompt commands; app kickoffs use the dedicated start functions below. */
    origin?: Extract<TurnOrigin, "user_authored" | "prompt_command">;
    /** One-turn-only prompt-command instruction, separated from the visible user command. */
    internalInstruction?: string;
    /** Legacy/UI compatibility copy of the visible prompt command. */
    displayText?: string;
    signal?: AbortSignal;
    /** Dictation: replays of the previous sentence before this answer (slow replays included). */
    replayCount?: number;
    /** "Say it again": this message re-produces the learner's previous sentence using the correction, from memory. */
    redo?: boolean;
    inputModality?: "writing" | "speaking";
    assistance?:
      | "none"
      | "intent"
      | "keyword"
      | "replay"
      | "sentence_starter"
      | "model"
      | "copy";
    responseLatencyMs?: number;
  } = {},
): Promise<TurnResult> {
  // Off-record turn (/btw "by the way"): standalone helper answer, no correction, not counted in future context, no compression.
  const offRecord = opts.offRecord ?? false;
  const origin =
    opts.origin ?? (opts.displayText ? "prompt_command" : "user_authored");
  const isPromptMacro = origin === "prompt_command";
  // Pre-v59 callers passed expanded prose as userInput plus displayText. Keep
  // that API shape safe while new callers pass visible input + an explicit
  // internalInstruction.
  const visibleUserInput =
    isPromptMacro && !opts.internalInstruction && opts.displayText
      ? opts.displayText
      : userInput;
  const internalInstruction = isPromptMacro
    ? opts.internalInstruction?.trim() ||
      (opts.displayText ? userInput.trim() : "")
    : undefined;
  if (isPromptMacro && !internalInstruction) {
    throw new Error("Prompt commands require an internal instruction");
  }
  const conversation = await getConversation(conversationId);
  if (offRecord) {
    if (isPromptMacro) {
      throw new Error("Prompt commands cannot be sent as off-record questions");
    }
    return runStandaloneSideQuestion(
      visibleUserInput,
      conversationId,
      cb,
      turnId,
    );
  }
  if (conversation?.kind === "learning_agent") {
    if (isPromptMacro) {
      throw new Error("Prompt commands are unavailable during focused lessons");
    }
    return runLearningTurn(
      visibleUserInput,
      conversationId,
      cb,
      false,
      turnId,
      offRecord,
    );
  }

  const agentModifiers = parseAgentModifiers(
    conversation?.agentModifiersJson ?? null,
  );
  if (isPromptMacro && (agentModifiers.drill || agentModifiers.masteryLesson)) {
    throw new Error("Prompt commands are unavailable during scripted training");
  }

  const provider = await getProvider(
    getConversationModelOverride(conversation),
  );
  if (!provider) throw new MissingApiKeyError();

  const config = loadConfig();
  const langs = {
    nativeLanguage: config.nativeLanguage,
    targetLanguage: config.targetLanguage,
    level: config.level,
  };

  const shouldGrade = !offRecord && !isPromptMacro;
  // Reply and tutor context are fetched in parallel, but tutor-only data must not block reply startup.
  // History is scoped to the current conversation (topics do not bleed); weakList / comfortableItems / reviewItems / proficiency come from the global mastery table.
  // Auto-compression: conversation context = rolling summary (older content) + all verbatim turns after the watermark. Falls back to pure verbatim when summary is NULL.
  const summaryPromise = getSummary(conversationId);
  const profilePromise = readProfile(config);
  const comfortableItemsPromise = getComfortableList();
  const reviewItemsPromise = getReviewDueList();
  const proficiencyPromise = getProficiencySnapshot();
  const weakListPromise = shouldGrade ? getWeakList() : Promise.resolve([]);
  const keyHintsPromise = shouldGrade
    ? getMasteryKeyHints()
    : Promise.resolve([]);
  // Session-level modifiers (difficulty/role/next-day from branching); normal conversations get an empty object, which the reply agent naturally ignores.
  const summaryData = await summaryPromise;
  const verbatimTurnsPromise = getTurnsAfterId(
    conversationId,
    summaryData.throughId,
  );
  // Shared minimal context (needed by BOTH the reply and the tutor): profile + verbatim turns + drill.
  // Resolving this subset first lets the tutor observer start its quick correction LLM call while the
  // reply-only loads (comfortable / review / proficiency / listening focus words) keep running in
  // parallel below — the correction no longer waits for reply-only data it never reads.
  const drillPromise = resolveDrill(agentModifiers);
  const [profileMd, verbatimTurns, drill] = await Promise.all([
    profilePromise,
    verbatimTurnsPromise,
    drillPromise,
  ]);
  const history = formatTurns(verbatimTurns);
  // The conversation agent sees these recent turns as real alternating messages; the string `history` above is still used for mastery-relevance ranking and the tutor.
  const historyTurns = toHistoryTurns(verbatimTurns);
  // The tutor only needs the most recent turns; do not feed all verbatim turns after the watermark into the structured analysis (saves tokens, shortens input).
  const tutorHistory = formatTurns(
    tailTurnsByCountAndChars(
      verbatimTurns,
      TUTOR_HISTORY_TURNS,
      TUTOR_HISTORY_CHARS,
    ),
  );
  const previousPartnerReply =
    [...verbatimTurns].reverse().find((turn) => turn.reply.trim())?.reply ?? "";
  const profileSlice = profileSliceForConversation(profileMd);
  const conversationPreferences = formatExperiencePreferences(
    profileMd,
    "conversation",
  );
  const tutorPreferences = formatExperiencePreferences(profileMd, "tutor");
  const tutorFlags = correctionPreferenceFlags(profileMd);
  const isSayDrill = drill?.def.interaction === "say-hidden";
  // Say drills with standard-answer grading: the target sentence is the one the prior AI turn presented
  // (the last verbatim reply). Hand it to the tutor so grading is a comparison, not free-form correction.
  const dictationStandardAnswer =
    isSayDrill && drill?.def.grading === "standard-answer"
      ? parseDictationReply(
          verbatimTurns[verbatimTurns.length - 1]?.reply ?? "",
        ).sentence || undefined
      : undefined;
  // feed: listening-words — load the listening-weak words so the reply agent can weave them into upcoming sentences.
  // Reply-only: kicked off now (drill is known) but awaited below, after the tutor observer has already started.
  const dictationFocusWordsPromise =
    drill?.def.feed === "listening-words"
      ? getListeningFocusWords()
      : Promise.resolve<string[] | undefined>(undefined);
  // In-band input hint: the reply agent appends a private [[HINT]] trailer that becomes
  // the input-box hint (full context, no extra call). Drills opt in via hints: on (all
  // built-ins keep it off); also gated by the user's auto-hints setting.
  const wantsInlineHint =
    (drill ? drill.def.hints === "on" : true) && config.inputHintsAuto;
  const tutorMemoryContext = Promise.all([
    weakListPromise,
    keyHintsPromise,
  ]).then(([weakListRaw, keyHints]) => {
    const weakList = rankMasteryItemsForInput(
      weakListRaw,
      visibleUserInput,
      tutorHistory,
    );
    // Drills with snapshotted target items (setup: review-items): the items go to the FRONT of the tutor's weak list,
    // so it reuses exactly these keys and its "correct" signals land on them (dropUntrackedCorrects keeps corrects only for listed keys).
    const drillItems = drill?.params.items ?? [];
    const weakListWithDrill =
      drillItems.length > 0
        ? [
            ...drillItems.map((item) => ({
              key: item.key,
              label: item.label,
              type: item.type,
              status: "struggling",
              example: item.example,
              notes: item.notes,
            })),
            ...weakList.filter(
              (w) => !drillItems.some((item) => item.key === w.key),
            ),
          ]
        : weakList;
    return { weakList: weakListWithDrill, keyHints };
  });
  void tutorMemoryContext.catch(() => {});
  // Reuse the turnId generated during optimistic rendering on the frontend (if provided): gives the UI bubble and the persisted DB row the same id,
  // so message editing (truncate by id) and "regenerate" (locate by id) can target this turn even before a refresh.
  const id = turnId ?? crypto.randomUUID();
  const evidenceContext: EvidenceContextInput = {
    // A say-hidden dictation turn measures comprehension from audio even though
    // the learner types the answer into the desktop composer.
    modality: isSayDrill ? "listening" : (opts.inputModality ?? "writing"),
    assistance:
      isSayDrill && (opts.replayCount ?? 0) > 0
        ? "replay"
        : (opts.assistance ?? "none"),
    elicitation: drill
      ? "review_task"
      : agentModifiers.masteryLesson || opts.redo
        ? "targeted"
        : "spontaneous",
    contextId: `conversation:${conversationId}`,
    ...(typeof opts.responseLatencyMs === "number" &&
    Number.isFinite(opts.responseLatencyMs) &&
    opts.responseLatencyMs >= 0
      ? { responseLatencyMs: Math.round(opts.responseLatencyMs) }
      : {}),
  };
  // Both observers and logs are attached to this turn; observers wait for turnPersisted before writing back, to avoid writing to a row not yet in the DB.
  let resolvePersisted!: (value: string) => void;
  let rejectPersisted!: (reason: unknown) => void;
  const turnPersisted = new Promise<string>((resolve, reject) => {
    resolvePersisted = resolve;
    rejectPersisted = reject;
  });
  void turnPersisted.catch(() => {}); // observers also catch; this is a safety net to prevent unhandled rejection

  // Reply-only fields start as placeholders so the tutor observer can be dispatched NOW, before the
  // reply-only loads finish. The tutor's quick pass reads none of them; it copies what it needs
  // synchronously before its first await, so overwriting them below (before dispatchReply) is safe.
  const ctx: PracticeContext = {
    kind: "practice",
    provider,
    conversationId,
    turnId: id,
    userInput: visibleUserInput,
    // Prompt macros steer only this reply via the APP INSTRUCTION path. Later
    // history sees visibleUserInput and never the stored internal instruction.
    openingInstruction: internalInstruction,
    langs,
    profileSlice,
    conversationPreferences,
    tutorPreferences,
    tutorFlags,
    summary: summaryData.summary ?? "",
    historyTurns,
    tutorHistory,
    previousPartnerReply,
    weakList: [],
    keyHints: [],
    tutorMemoryContext,
    comfortableItems: [],
    reviewItems: [],
    proficiency: EMPTY_PROFICIENCY_SNAPSHOT,
    agentModifiers,
    drill,
    dictationStandardAnswer,
    dictationFocusWords: undefined,
    sayDrillReplayCount: opts.replayCount,
    redoTurn: opts.redo,
    evidenceContext,
    includeHintTrailer: wantsInlineHint,
    callbacks: cb,
    turnPersisted,
  };

  // Dispatch the tutor observer NOW so its quick correction LLM call overlaps with the reply-only loads below.
  // Observers are fire-and-forget; they wait for turnPersisted themselves before running accounting.
  // Off-record / prompt-macro turns are not graded (the former is a side question, the latter an app directive):
  // do not dispatch observers; instead tell the UI immediately that this turn has no correction (clears the "analyzing" state).
  if (offRecord || isPromptMacro) cb.onAnalysis(null);
  else dispatchObservers(ctx);

  // Reply-only loads: comfortable / review / proficiency / listening focus words. Needed to build the conversation
  // prompt; awaited here (they were kicked off above) and ranked against this turn's input + history, then written
  // back onto ctx before the reply producer reads them.
  const [
    comfortableItemsRaw,
    reviewItemsRaw,
    proficiency,
    dictationFocusWords,
  ] = await Promise.all([
    comfortableItemsPromise,
    reviewItemsPromise,
    proficiencyPromise,
    dictationFocusWordsPromise,
  ]);
  ctx.comfortableItems = rankMasteryItemsForInput(
    comfortableItemsRaw,
    visibleUserInput,
    history,
  );
  ctx.reviewItems = rankMasteryItemsForInput(
    reviewItemsRaw,
    visibleUserInput,
    history,
  );
  ctx.proficiency = proficiency;
  ctx.dictationFocusWords = dictationFocusWords;

  // The reply is abortable (stop generating): on abort it resolves with the partial streamed so far, which is then persisted normally.
  // The delta gate keeps the private [[HINT]] trailer (and a chunk-split marker) out of the live display.
  const replyPromise = runAbortableStream(
    (onDelta) => dispatchReply(ctx, onDelta),
    createHintDeltaGate(cb.onReplyDelta),
    opts.signal,
  );

  let rawReply: string;
  try {
    rawReply = await replyPromise;
  } catch (e) {
    rejectPersisted(e); // reply failed → turn is not persisted, observers abandon accounting (consistent with pre-migration behavior)
    throw e;
  }
  // Strip the private [[HINT]] trailer: only the visible part is persisted, spoken,
  // and returned. The hint is cached below as this turn's input-box hint.
  const { visible: reply, hint: trailerHint } = splitReplyTrailer(rawReply);

  try {
    await persistTurn(conversationId, visibleUserInput, reply, null, id, {
      excludeFromContext: offRecord,
      displayText: opts.displayText,
      origin,
      internalInstruction,
    });
  } catch (e) {
    rejectPersisted(e); // persistence failed → observers abandon bookkeeping instead of awaiting forever
    throw e;
  }
  resolvePersisted(id);
  cb.onReplyComplete?.(reply);

  // Cache the in-band hint before returning, so the UI's post-reply check finds it
  // (and skips the standalone-generator fallback). Cache failure only costs that
  // fallback call — never the turn.
  const inlineHint =
    wantsInlineHint && trailerHint ? sanitizeHint(trailerHint) : "";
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
    } catch (e) {
      logError("turn", "In-band hint cache write failed", e);
    }
  }

  // Auto-compression: when approaching the context limit, fold the oldest verbatim turns into the rolling summary in the background. Does not block the next turn's input.
  // Non-history dynamic block = profile + review list, added on top of the fixed reserve so the watermark reflects the actual load this turn.
  // Off-record turns do not enter context and therefore add no compression pressure; skip.
  if (!offRecord) {
    void maybeCompressConversation(
      conversationId,
      estimateNonHistoryTokens(
        profileSlice,
        ctx.comfortableItems,
        ctx.reviewItems,
      ),
    );
  }

  return { reply, analysis: null };
}

export async function retryTurnAnalysis(
  conversationId: string,
  turnId: string,
  cb: Pick<TurnCallbacks, "onAnalysis">,
): Promise<void> {
  const target = await getTurn(turnId);
  if (!target || target.conversationId !== conversationId) {
    throw new Error("Turn not found");
  }
  if (
    target.excludeFromContext === 1 ||
    effectiveTurnOrigin(target) !== "user_authored" ||
    !target.userInput.trim()
  ) {
    cb.onAnalysis(null);
    return;
  }

  const conversation = await getConversation(conversationId);
  if (conversation?.kind === "learning_agent") {
    cb.onAnalysis(null);
    return;
  }

  const provider = await getProvider(
    getConversationModelOverride(conversation),
  );
  if (!provider) throw new MissingApiKeyError();

  const config = loadConfig();
  const langs = {
    nativeLanguage: config.nativeLanguage,
    targetLanguage: config.targetLanguage,
    level: config.level,
  };
  const {
    summaryData,
    weakListRaw,
    profileMd,
    comfortableItemsRaw,
    reviewItemsRaw,
    proficiency,
    keyHints,
    verbatimTurns,
  } = await loadTurnContextData(conversationId, config);
  const targetIndex = verbatimTurns.findIndex((turn) => turn.id === turnId);
  const contextTurns =
    targetIndex >= 0
      ? verbatimTurns.slice(0, targetIndex)
      : verbatimTurns.filter((turn) => turn.createdAt < target.createdAt);
  const history = formatTurns(contextTurns);
  const tutorHistory = formatTurns(
    tailTurnsByCountAndChars(
      contextTurns,
      TUTOR_HISTORY_TURNS,
      TUTOR_HISTORY_CHARS,
    ),
  );
  const previousPartnerReply =
    [...contextTurns].reverse().find((turn) => turn.reply.trim())?.reply ?? "";
  const weakList = rankMasteryItemsForInput(
    weakListRaw,
    target.userInput,
    tutorHistory,
  );
  const reviewItems = rankMasteryItemsForInput(
    reviewItemsRaw,
    target.userInput,
    history,
  );
  const comfortableItems = rankMasteryItemsForInput(
    comfortableItemsRaw,
    target.userInput,
    history,
  );
  const profileSlice = profileSliceForConversation(profileMd);
  const tutorPreferences = formatExperiencePreferences(profileMd, "tutor");
  const tutorFlags = correctionPreferenceFlags(profileMd);
  const agentModifiers = parseAgentModifiers(
    conversation?.agentModifiersJson ?? null,
  );
  const drill = await resolveDrill(agentModifiers);
  const isSayDrill = drill?.def.interaction === "say-hidden";
  const dictationStandardAnswer =
    isSayDrill && drill?.def.grading === "standard-answer"
      ? parseDictationReply(contextTurns[contextTurns.length - 1]?.reply ?? "")
          .sentence || undefined
      : undefined;
  const dictationFocusWords =
    drill?.def.feed === "listening-words"
      ? await getListeningFocusWords()
      : undefined;

  dispatchTurnAnalysisObservers({
    kind: "practice",
    provider,
    conversationId,
    turnId,
    userInput: target.userInput,
    langs,
    profileSlice,
    conversationPreferences: "",
    tutorPreferences,
    tutorFlags,
    summary: summaryData.summary ?? "",
    historyTurns: toHistoryTurns(contextTurns),
    tutorHistory,
    previousPartnerReply,
    weakList,
    keyHints,
    comfortableItems,
    reviewItems,
    proficiency,
    agentModifiers,
    drill,
    dictationStandardAnswer,
    dictationFocusWords,
    callbacks: {
      onReplyDelta: () => {},
      onAnalysis: cb.onAnalysis,
    },
    turnPersisted: Promise.resolve(turnId),
  });
}

export async function startLearningSession(
  conversationId: string,
  cb: TurnCallbacks,
  turnId?: string,
  _opts?: { signal?: AbortSignal },
): Promise<TurnResult> {
  return runLearningTurn("", conversationId, cb, true, turnId);
}

// Open a conversation with a hidden app kickoff (the AI speaks first): loads the same per-turn context as a normal
// practice turn, runs the reply agent with the given opening instruction, persists the empty-user opening turn, and
// reports no correction. Shared by derived conversations and rapid-fire drills — the per-conversation behavior
// (derived context / quickfire scenario) is already in agent_modifiers_json and injected via SESSION ADJUSTMENTS.
async function openConversationWithInstruction(
  conversationId: string,
  openingInstruction: string,
  origin: Extract<TurnOrigin, "training_kickoff" | "system_action">,
  cb: TurnCallbacks,
  turnId?: string,
): Promise<TurnResult> {
  const conv = await getConversation(conversationId);

  const provider = await getProvider(getConversationModelOverride(conv));
  if (!provider) throw new MissingApiKeyError();

  const openingModifiers = parseAgentModifiers(
    conv?.agentModifiersJson ?? null,
  );

  const config = loadConfig();
  const langs = {
    nativeLanguage: config.nativeLanguage,
    targetLanguage: config.targetLanguage,
    level: config.level,
  };

  const {
    summaryData,
    weakListRaw,
    profileMd,
    comfortableItemsRaw,
    reviewItemsRaw,
    proficiency,
    keyHints,
    verbatimTurns,
  } = await loadTurnContextData(conversationId, config);
  const history = formatTurns(verbatimTurns);
  const weakList = rankMasteryItemsForInput(
    weakListRaw,
    openingInstruction,
    history,
  );
  const reviewItems = rankMasteryItemsForInput(
    reviewItemsRaw,
    openingInstruction,
    history,
  );
  const comfortableItems = rankMasteryItemsForInput(
    comfortableItemsRaw,
    openingInstruction,
    history,
  );
  const profileSlice = profileSliceForConversation(profileMd);
  const conversationPreferences = formatExperiencePreferences(
    profileMd,
    "conversation",
  );
  const id = turnId ?? crypto.randomUUID();
  const turnPersisted = Promise.resolve(id);
  const drill = await resolveDrill(openingModifiers);
  // feed: listening-words — the kickoff also gets the listening review words, so even the first sentence can re-expose one.
  const dictationFocusWords =
    drill?.def.feed === "listening-words"
      ? await getListeningFocusWords()
      : undefined;

  const ctx: PracticeContext = {
    kind: "practice",
    provider,
    conversationId,
    turnId: id,
    userInput: "",
    openingInstruction,
    langs,
    profileSlice,
    conversationPreferences,
    tutorPreferences: "",
    tutorFlags: {
      ignoreCapitalizationIssues: false,
      ignorePunctuationIssues: false,
    },
    summary: summaryData.summary ?? "",
    historyTurns: toHistoryTurns(verbatimTurns),
    tutorHistory: "",
    weakList,
    keyHints,
    comfortableItems,
    reviewItems,
    proficiency,
    agentModifiers: openingModifiers,
    drill,
    dictationFocusWords,
    callbacks: cb,
    turnPersisted,
  };

  const reply = await dispatchReply(ctx, cb.onReplyDelta);
  await persistTurn(conversationId, "", reply, null, id, {
    origin,
    internalInstruction: openingInstruction,
  });
  cb.onReplyComplete?.(reply);
  cb.onAnalysis(null);

  void maybeCompressConversation(
    conversationId,
    estimateNonHistoryTokens(profileSlice, comfortableItems, reviewItems),
  );
  return { reply, analysis: null };
}

export async function startDerivedConversation(
  conversationId: string,
  cb: TurnCallbacks,
  turnId?: string,
  _opts?: { signal?: AbortSignal },
): Promise<TurnResult> {
  const provider = await getProvider();
  if (!provider) throw new MissingApiKeyError();

  let openingInstruction = "";
  try {
    const derivedContext = await derivePendingAction(conversationId);
    await completeDerivedConversation(conversationId, derivedContext);
    openingInstruction = `Start this newly derived conversation now. Follow the derived conversation context exactly, especially this opening instruction: ${derivedContext.openingInstruction}`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await failDerivedConversation(conversationId, msg);
    throw e;
  }

  return openConversationWithInstruction(
    conversationId,
    openingInstruction,
    "system_action",
    cb,
    turnId,
  );
}

// Kick off a drill session: the AI opens with the drill's # Opening instruction (say drills get the
// [[SAY]] wrapping requirement appended by code). The drill rules/params live in agent_modifiers_json
// and reach the reply agent through SESSION ADJUSTMENTS; subsequent learner answers go through the
// normal graded runTurn.
export async function startDrillSession(
  conversationId: string,
  cb: TurnCallbacks,
  turnId?: string,
  _opts?: { signal?: AbortSignal },
): Promise<TurnResult> {
  const conv = await getConversation(conversationId);
  const drill = await resolveDrill(
    parseAgentModifiers(conv?.agentModifiersJson ?? null),
  );
  if (!drill) throw new Error("This conversation has no drill configured");
  const opening = renderDrillOpening(
    drill.def,
    drill.params,
    drillLangExtras(loadConfig()),
  );
  return openConversationWithInstruction(
    conversationId,
    opening,
    "training_kickoff",
    cb,
    turnId,
  );
}

// Open a normal practice conversation on a chosen topic (the AI speaks first). The learner picked a recommended chip
// on the new-chat start page; from here it is an ordinary practice conversation (graded turns, no persistent modifier
// — the topic only seeds this opening turn and then lives on in the conversation history).
export async function startTopicConversation(
  conversationId: string,
  topic: string,
  cb: TurnCallbacks,
  turnId?: string,
  _opts?: { signal?: AbortSignal },
): Promise<TurnResult> {
  const openingInstruction = `Open a fresh, casual conversation centered on this topic: "${topic.trim()}". Lead with your own angle or a question that gets the user talking about it, calibrated to their level. Keep it natural and inviting — don't summarize the topic back or quiz them mechanically. Keep your opening to one or two sentences in the target language.`;
  return openConversationWithInstruction(
    conversationId,
    openingInstruction,
    "system_action",
    cb,
    turnId,
  );
}

// Open a focused lesson stored in the conversation's persistent modifiers.
// The full teaching contract is injected on every later turn; this opening
// instruction only asks the partner to begin with the first diagnostic step.
export async function startMasteryLessonConversation(
  conversationId: string,
  openingInstruction: string,
  cb: TurnCallbacks,
  turnId?: string,
  _opts?: { signal?: AbortSignal },
): Promise<TurnResult> {
  return openConversationWithInstruction(
    conversationId,
    openingInstruction,
    "training_kickoff",
    cb,
    turnId,
  );
}

async function runLearningTurn(
  userInput: string,
  conversationId: string,
  cb: TurnCallbacks,
  kickoff: boolean,
  turnId?: string,
  offRecord = false,
): Promise<TurnResult> {
  const conversation = await getConversation(conversationId);
  const provider = await getProvider(
    getConversationModelOverride(conversation),
  );
  if (!provider) throw new MissingApiKeyError();

  const agentId = conversation?.learningAgentId;
  if (!agentId) throw new Error(staticT("errors.lessonNoAgent"));

  const agent = await getLearningAgent(agentId);
  if (!agent) throw new Error(staticT("errors.agentNotFound"));

  const config = loadConfig();
  // Auto-compression: lesson context = rolling summary (older content) + all verbatim turns after the watermark. Falls back to pure verbatim when summary is NULL.
  const [summaryData, dataContext, profileMd] = await Promise.all([
    getSummary(conversationId),
    buildLearningDataContext(agent, config),
    readProfile(config),
  ]);
  const experiencePreferences = formatExperiencePreferences(
    profileMd,
    "learning",
  );
  const historyTurns = toHistoryTurns(
    await getTurnsAfterId(conversationId, summaryData.throughId),
  );

  const id = turnId ?? crypto.randomUUID();
  // Lesson turns do not run observers; turnPersisted exists only to satisfy the ConversationContext shape and resolves after persistence.
  let resolvePersisted!: (value: string) => void;
  const turnPersisted = new Promise<string>((resolve) => {
    resolvePersisted = resolve;
  });
  void turnPersisted.catch(() => {});

  const ctx: LearningContext = {
    kind: "learning_agent",
    provider,
    conversationId,
    turnId: id,
    userInput,
    langs: {
      nativeLanguage: config.nativeLanguage,
      targetLanguage: config.targetLanguage,
      level: config.level,
    },
    experiencePreferences,
    agentName: agent.name,
    agentPrompt: agent.prompt,
    dataContext,
    summary: summaryData.summary ?? "",
    historyTurns,
    kickoff,
    callbacks: cb,
    turnPersisted,
  };

  const reply = await dispatchReply(ctx, cb.onReplyDelta);

  await persistTurn(conversationId, userInput, reply, null, id, {
    excludeFromContext: offRecord,
    origin: kickoff ? "training_kickoff" : "user_authored",
  });
  resolvePersisted(id);
  cb.onReplyComplete?.(reply);
  // Lesson chat also feeds learning-only profile maintenance: explicit goals,
  // preferences, attempts, and language evidence may be observed here too.
  // Kickoff turns carry no learner speech; off-record turns are excluded from context.
  if (!offRecord && userInput.trim()) void maybeRunMaintainer();
  // Auto-compression: when approaching the context limit, fold the oldest verbatim turns into the rolling summary in the background. Does not block the next turn's input.
  // Lesson non-history dynamic block = dataContext + agent prompt, which is typically much larger than a normal conversation, so the reserve is raised accordingly.
  // Off-record turns do not enter context; skip compression.
  if (!offRecord) {
    const nonHistoryTokens =
      estimateTokens(dataContext) + estimateTokens(agent.prompt);
    void maybeCompressConversation(conversationId, nonHistoryTokens);
  }
  cb.onAnalysis(null);
  return { reply, analysis: null };
}

// Regenerate the latest conversation reply: re-run the conversation agent with the same user input and the history "before this turn",
// streaming a new reply and overwriting the persisted one. Correction is unchanged (only the AI sentence is replaced; the user's analysis is untouched).
// Only available for normal practice conversations; lesson sessions do not expose this operation.
export async function regenerateReply(
  conversationId: string,
  turnId: string,
  cb: {
    onReplyDelta: (delta: string) => void;
    onReplyComplete?: (reply: string) => void;
    onContext?: (promptTokens: number) => void;
  },
): Promise<string> {
  const conv = await getConversation(conversationId);
  const regenModifiers = parseAgentModifiers(conv?.agentModifiersJson ?? null);
  const provider = await getProvider(getConversationModelOverride(conv));
  if (!provider) throw new MissingApiKeyError();

  const config = loadConfig();
  // Context composition matches the conversation side of runTurn: summary + verbatim turns after watermark, with profile / review / calibration / session modifiers layered on top.
  const [
    summaryData,
    profileMd,
    comfortableItemsRaw,
    reviewItemsRaw,
    proficiency,
  ] = await Promise.all([
    getSummary(conversationId),
    readProfile(config),
    getComfortableList(),
    getReviewDueList(),
    getProficiencySnapshot(),
  ]);
  const verbatimTurns = await getTurnsAfterId(
    conversationId,
    summaryData.throughId,
  );
  const idx = verbatimTurns.findIndex((t) => t.id === turnId);
  if (idx < 0) throw new Error(staticT("errors.regenerateTurnNotFound"));
  const target = verbatimTurns[idx];
  const targetVisibleInput = visibleTurnInput(target);
  const targetOrigin = effectiveTurnOrigin(target);
  // History uses only verbatim turns "before this turn": exclude the regenerated turn and everything after it, to avoid feeding the old reply back in.
  const history = formatTurns(verbatimTurns.slice(0, idx));
  const reviewItems = rankMasteryItemsForInput(
    reviewItemsRaw,
    targetVisibleInput,
    history,
  );
  const comfortableItems = rankMasteryItemsForInput(
    comfortableItemsRaw,
    targetVisibleInput,
    history,
  );
  const experiencePreferences = formatExperiencePreferences(
    profileMd,
    "conversation",
  );
  const regenDrill = await resolveDrill(regenModifiers);

  const reply = await converse(
    provider,
    {
      nativeLanguage: config.nativeLanguage,
      targetLanguage: config.targetLanguage,
      level: config.level,
      experiencePreferences,
      profileSlice: profileSliceForConversation(profileMd),
      comfortableItems,
      reviewItems,
      calibrationHint: proficiency.calibrationHint,
      sessionAdjustments: formatModifierInstructions(regenModifiers, {
        drillBlock: regenDrill
          ? renderDrillInstructions(
              regenDrill.def,
              regenDrill.params,
              drillLangExtras(config),
            )
          : undefined,
      }),
      summary: summaryData.summary ?? "",
      historyTurns: toHistoryTurns(verbatimTurns.slice(0, idx)),
      userInput: targetVisibleInput,
      openingInstruction:
        targetOrigin === "user_authored"
          ? undefined
          : target.internalInstruction?.trim() || undefined,
      customInstructions: getBuiltinAgentOverride("builtin:conversation")
        ?.instructions,
    },
    cb.onReplyDelta,
    cb.onContext,
  );

  await updateTurnReply(turnId, reply);
  cb.onReplyComplete?.(reply);
  return reply;
}
