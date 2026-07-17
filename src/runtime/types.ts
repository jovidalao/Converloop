// Agent Runtime — type layer for hook dispatch seams.
// This file only defines types and hook names, no runtime logic.

import type { PersonaConversationIdentity } from "../agents/conversation";
import type { HistoryTurn } from "../agents/history-messages";
import type { TutorAnalysis } from "../agents/schema";
import type { MasteryKeyHint, WeakItem } from "../agents/tutor";
import type {
  AgentModifiers,
  BranchKind,
  NewConversationContext,
} from "../db/conversations";
import type {
  LearningAgentOutputMode,
  TransformerStage,
} from "../db/learning-agents";
import type { ComfortableItem, ReviewItem } from "../db/mastery";
import type { ResolvedDrill } from "../drills/types";
import type { ProficiencySnapshot } from "../lib/proficiency";
import type { CorrectionPreferenceFlags } from "../profile/preferences";
import type { ModelProvider } from "../providers/types";

// Runtime phase hooks. Only register hooks that are actually wired up and will be written to the agent_job run log
// (YAGNI: add new mount points when needed, don't pre-reserve unwired constants).
export const HOOKS = {
  conversationReply: "conversation.reply",
  conversationObserve: "conversation.observe",
  conversationAction: "conversation.action",
  turnExplain: "turn.explain",
  turnBilingual: "turn.bilingual",
  turnTranslate: "turn.translate",
  turnReplyTransform: "turn.reply_transform",
} as const;

export type HookName = (typeof HOOKS)[keyof typeof HOOKS];

export type AgentKind =
  | "reply_producer"
  | "observer"
  | "transformer"
  | "action"
  | "background";

// Agent library grouped by "entry point": where the user triggers it / when it appears, not the technical kind.
export type AgentEntry =
  | "auto_turn" // automatic every turn (conversation partner / correction tutor / custom observer)
  | "selection" // when text is selected (selection explain/translate)
  | "reply_action" // reply action buttons (explain / bilingual / custom reply transformers)
  | "message_action" // user-message buttons (custom transformer on the user's own turn)
  | "derive" // derive a new conversation (conversation derivation action / custom action)
  | "lesson"; // focused lesson (lesson teacher)

// Re-export so runtime consumers can `import { TransformerStage } from "../runtime"`.
export type { TransformerStage } from "../db/learning-agents";

// Metadata for agent library display (end users see "what this capability does / when it runs / what it reads/writes", not hooks/schema).
export interface AgentCard {
  title: string;
  description: string;
  entry: AgentEntry; // entry group (how to use / when it appears)
  timing: string; // when it runs
  reads: string; // what data it can read
  writes: string; // whether it will propose writing to learning memory
  canDisable: boolean; // main reply cannot be disabled; observers / actions can be
}

// One catalog entry exported by the registry to the agent library.
export interface AgentCatalogEntry {
  id: string;
  kind: AgentKind;
  enabled: boolean;
  scope?: ActionScope;
  card?: AgentCard;
  /** reply_transformer entries: the chosen lucide icon name, for the list row glyph. */
  icon?: string | null;
}

export type ConversationKind = "practice" | "learning_agent";

export interface Langs {
  nativeLanguage: string;
  targetLanguage: string;
  level: string;
}

// Callbacks pushed back to the UI when the main reply completes / correction arrives (orchestrator's TurnCallbacks has this shape).
export interface ConversationCallbacks {
  onReplyDelta: (delta: string) => void;
  /** Triggered when the conversation stream ends and the user can continue typing; correction is still running in the background. */
  onReplyComplete?: (reply: string) => void;
  /** Estimated prompt size (tokens) of the messages actually sent to the reply agent this turn — the real context
   *  the model receives (system prompt + scaffolds + summary + history + input). Drives the UI context-usage meter. */
  onContext?: (promptTokens: number) => void;
  onAnalysis: (
    analysis: TutorAnalysis | null,
    opts?: {
      error?: string;
      proseFeedback?: string;
      /** Developer diagnostic (degradation reasons, raw output previews). Shown collapsed, never as the error line. */
      diagnostic?: string;
    },
  ) => void;
  /** Progressive fast-correction partials streamed before the complete quick analysis is ready.
   *  Display-only: updates the user bubble's diff early. Never recorded into mastery (the final
   *  onAnalysis after the memory pass is the source of truth for bookkeeping). Optional. */
  onPartialAnalysis?: (analysis: TutorAnalysis) => void;
  /** Persona-aware streaming callbacks. Primary replies also use the legacy callbacks above. */
  onPersonaReplyStart?: (personaId: string) => void;
  onPersonaReplyDelta?: (personaId: string, delta: string) => void;
  onPersonaReplyComplete?: (personaId: string, reply: string) => void;
  /** A non-primary persona failed after the primary reply was already kept. */
  onPersonaReplyError?: (personaId: string, error: unknown) => void;
  /** An optional observer failed without invalidating the main reply. */
  onCapabilityError?: (agentId: string, error: unknown) => void;
}

// Shared context for both conversation kinds. All DB queries are resolved in the orchestrator and passed in; agents only read, never query.
interface BaseContext {
  provider: ModelProvider;
  conversationId: string;
  /** Current turn id (passed from UI or generated locally); observer writes back to this turn. */
  turnId: string;
  userInput: string;
  /** App-triggered hidden kickoff for an empty derived conversation. */
  openingInstruction?: string;
  langs: Langs;
  summary: string;
  /** Verbatim recent turns after the summary watermark, sent to the reply agents as real alternating user/assistant messages. */
  historyTurns: HistoryTurn[];
  callbacks: ConversationCallbacks;
  /** Off-record side question: reply without surrounding chat/lesson context. */
  standaloneQuestion?: boolean;
  /** Resolves once the turn row is persisted (= safe to write analysis_json); rejects if persistence fails.
   *  Observers wait for this before writing back, to avoid writing to a non-existent row. */
  turnPersisted: Promise<string>;
}

export interface PracticeContext extends BaseContext {
  kind: "practice";
  profileSlice: string;
  conversationPreferences: string;
  tutorPreferences: string;
  tutorFlags: CorrectionPreferenceFlags;
  /** Tutor only sees the most recent few turns; conversation sees all verbatim turns after the watermark. */
  tutorHistory: string;
  /** Latest AI reply before this user message, used only to make the tutor's "natural" rewrite context-aware. */
  previousPartnerReply?: string;
  weakList: WeakItem[];
  keyHints: MasteryKeyHint[];
  /** Full Tutor bookkeeping context. The visible fast correction can run before
   *  this resolves; the background memory pass awaits it for stable keys. */
  tutorMemoryContext?: Promise<{
    weakList: WeakItem[];
    keyHints: MasteryKeyHint[];
  }>;
  comfortableItems: ComfortableItem[];
  reviewItems: ReviewItem[];
  proficiency: ProficiencySnapshot;
  /** Session-level adjustments (difficulty/role/next-day from branches); empty object for normal conversations. */
  agentModifiers: AgentModifiers;
  /** Drill conversations: the resolved drill (live row preferred, modifier snapshot fallback). The
   *  reply agent renders its instruction block from this; the tutor reads grading/mastery from it. */
  drill?: ResolvedDrill;
  /** Say drills only: the exact target sentence of the previous AI turn. When set, the tutor grades
   *  the attempt against this standard answer instead of as free-form conversation. */
  dictationStandardAnswer?: string;
  /** feed: listening-words — tracked listening-weak words to weave into upcoming sentences (loaded per turn by the orchestrator). */
  dictationFocusWords?: string[];
  /** Say drills: replays of the previous sentence (incl. slow replays) — live difficulty signal for the next sentence. */
  sayDrillReplayCount?: number;
  /** "Say it again": this turn re-produces the learner's previous sentence using the correction, from memory. */
  redoTurn?: boolean;
  /** Ask the reply agent for a private [[HINT]] trailer (input-box coaching hint, stripped before display/TTS/history). */
  includeHintTrailer?: boolean;
  persona?: PersonaConversationIdentity;
  namedHistory?: string;
  groupMembers?: string[];
  responseRole?: {
    kind: "secondary";
    primaryName: string;
    primaryReply: string;
  };
}

export interface LearningContext extends BaseContext {
  kind: "learning_agent";
  experiencePreferences: string;
  agentName: string;
  agentPrompt: string;
  dataContext: string;
  kickoff: boolean;
}

export type ConversationContext = PracticeContext | LearningContext;

// reply_producer: unique per conversation by kind, streams the main reply.
export interface ReplyProducer {
  id: string;
  kind: "reply_producer";
  conversationKind: ConversationKind;
  card?: AgentCard;
  run: (
    ctx: ConversationContext,
    onDelta: (delta: string) => void,
  ) => Promise<string>;
}

// observer: runs in parallel with the main reply, produces structured signals and handles code bookkeeping itself (LLM does not touch counts).
// Phase 1 only runs on the practice hot path, so only PracticeContext is seen.
export interface Observer {
  id: string;
  kind: "observer";
  /** True when this observer is responsible for resolving ChatView's correction/analysis pending state. */
  providesTurnAnalysis?: boolean;
  card?: AgentCard;
  run: (ctx: PracticeContext) => Promise<void>;
}

// action (conversation.action hook): user-click-triggered conversation actions (branch, swap roles, adjust difficulty, etc.).
// scope="session" is retained for compatibility with imported/legacy actions;
// first-party and editor-created actions are message-scoped and render on that turn.
// Most actions are just "code creates a branch + injects modifiers"; run returns the new conversation id to navigate to.
export type ActionScope = "session" | "turn";

export interface ActionContext {
  conversationId: string;
  sourceTurnId?: string;
}

export interface DerivationContext {
  newConversationId: string;
  sourceConversationId: string;
  sourceTurnId?: string | null;
}

export interface ActionResult {
  /** Id of the newly created branch conversation; UI navigates to it. */
  navigateTo?: string;
}

export interface ActionAgent {
  id: string;
  kind: "action";
  scope: ActionScope;
  label: string;
  description?: string;
  branchKind?: BranchKind;
  baseModifiers?: AgentModifiers;
  card?: AgentCard;
  /** Conversation derivation actions create a pending conversation first, then generate context on that page. */
  deriveContext?: (ctx: DerivationContext) => Promise<NewConversationContext>;
  /** Deterministic/non-derivation actions, e.g. copying a message branch or creating a lesson. */
  run?: (ctx: ActionContext) => Promise<ActionResult>;
}

// On-demand transformers (explain / bilingual / selection): run directly at the call site by the orchestrator + logged via runLogged,
// not dispatched through the hot path. Only metadata is registered here for agent library display (always available, no toggle).
export interface TransformerInfo {
  id: string;
  card: AgentCard;
}

// Custom reply transformers (user-created, kind="reply_transformer"): a runnable transformer triggered by a per-reply
// button. Unlike builtin TransformerInfo (metadata-only), these carry run() and the button's icon / output mode / auto-run flag.
export interface ReplyTransformerInput {
  turnId: string;
  /** The text the transformer runs on: the AI reply (ai_reply stage) or the learner's message (user_message stage). */
  text: string;
}

// panel/replace return Markdown for the chat to render; coach/memory persist a side artifact and return nothing.
export interface ReplyTransformerResult {
  markdown?: string;
}

export interface ReplyTransformer {
  id: string;
  kind: "transformer";
  card: AgentCard;
  icon: string | null;
  outputMode: LearningAgentOutputMode;
  autoRun: boolean;
  /** Which turn the button attaches to: under the AI reply or under the learner's own message. */
  stage: TransformerStage;
  run: (input: ReplyTransformerInput) => Promise<ReplyTransformerResult>;
}
