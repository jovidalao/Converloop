import {
  BookOpenIcon,
  BookOpenTextIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  LanguagesIcon,
  LightbulbIcon,
  MoreHorizontalIcon,
  PencilIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SparklesIcon,
  TextSearchIcon,
} from "lucide-react";
import {
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Options } from "react-markdown";
import type { TutorAnalysis } from "../../agents/schema";
import { useConfig } from "../../config";
import type { NewConversationContext } from "../../db/conversations";
import type { ChatTurn } from "../../db/turns";
import { useTranslation } from "../../i18n";
import {
  type AppActionId,
  actionAriaKeyshortcuts,
  actionShortcutLabel,
  actionShortcutTitle,
  useKeybindings,
} from "../../lib/app-actions";
import { emitAppEvent } from "../../lib/app-events";
import {
  closeDetail,
  openDetail,
  useDetailVisibility,
} from "../../lib/detail-panel";
import { type DisplayError, describeError } from "../../lib/error-display";
import { languageToBcp47 } from "../../lib/language";
import {
  applyLearningTurnMasteryPreview,
  bilingualReply,
  MissingApiKeyError,
  previewLearningTurnMastery,
} from "../../orchestrator";
import { supportsReadingGuide } from "../../reading-guide";
import { getActions, isAgentEnabled, isAgentHidden } from "../../runtime";
import type { PersonaSpeechProfile } from "../../tts/persona";
import { conversationActionDisplay } from "../conversation-action-display";
import { Detail } from "../Detail";
import {
  CorrectionDetail,
  CorrectionEntry,
  UserSentence,
} from "../InlineCorrection";
import { Markdown } from "../Markdown";
import { useReplyDetail } from "../ReplyDetail";
import { remarkBilingual } from "../remark-bilingual";
import { remarkReadingGuide } from "../remark-reading-guide";
import { SpeakButton } from "../SpeakButton";
import { AiErrorNotice } from "../ui/ai-error-notice";
import { AnchoredPopover } from "../ui/anchored-popover";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Spinner } from "../ui/spinner";
import {
  type ActivePanelId,
  ReplyTransformerButtons,
  ReplyTransformerPanels,
  useReplyTransformers,
} from "./reply-transformers";

// Copy the reply; briefly shows a checkmark after copying.
export function CopyButton({
  text,
  shortcutLabel,
  ariaKeyShortcuts,
}: {
  text: string;
  shortcutLabel?: string;
  ariaKeyShortcuts?: string;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);
  return (
    <Button
      type="button"
      variant="action"
      size="action"
      title={
        shortcutLabel
          ? `${t("common.copy")} · ${shortcutLabel}`
          : t("common.copy")
      }
      aria-keyshortcuts={ariaKeyShortcuts}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          if (timerRef.current !== null) window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(() => {
            setCopied(false);
            timerRef.current = null;
          }, 1200);
        });
      }}
    >
      {copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
    </Button>
  );
}

// Message edit entry. ChatView decides whether it edits in place or asks for a
// new/current-conversation destination.
function EditFromHereButton({
  onClick,
  disabled = false,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      variant="action"
      size="action"
      title={disabled ? t("chat.editUnavailableBusy") : t("chat.editFromHere")}
      disabled={disabled}
      onClick={onClick}
    >
      <PencilIcon size={16} />
    </Button>
  );
}

function LessonMasteryButton({
  conversationId,
  turnId,
  disabled = false,
  onChanged,
}: {
  conversationId: string;
  turnId: string;
  disabled?: boolean;
  onChanged?: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [preview, setPreview] = useState<Awaited<
    ReturnType<typeof previewLearningTurnMastery>
  > | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);

  async function previewRun() {
    if (busy || disabled) return;
    setBusy(true);
    setPreview(null);
    setMessage(null);
    setError(null);
    try {
      const result = await previewLearningTurnMastery(conversationId, turnId);
      setPreview(result);
      if (result.signals.length === 0) setMessage(result.summary);
      onChanged?.();
    } catch (e) {
      setError(
        e instanceof MissingApiKeyError
          ? e.message
          : e instanceof Error
            ? e.message
            : String(e),
      );
    } finally {
      setBusy(false);
    }
  }

  async function applyRun() {
    if (!preview || applying || disabled) return;
    setApplying(true);
    setMessage(null);
    setError(null);
    try {
      const result = await applyLearningTurnMasteryPreview(
        conversationId,
        turnId,
        preview,
      );
      setMessage(
        result.applied > 0
          ? t("chat.masteryWritten", { n: result.applied })
          : result.summary,
      );
      setPreview(null);
      onChanged?.();
    } catch (e) {
      setError(
        e instanceof MissingApiKeyError
          ? e.message
          : e instanceof Error
            ? e.message
            : String(e),
      );
    } finally {
      setApplying(false);
    }
  }

  return (
    <span ref={triggerRef} className="inline-flex items-center gap-1">
      <Button
        type="button"
        variant="action"
        size="action"
        title={t("chat.recordMastery")}
        disabled={disabled || busy}
        onClick={() => void previewRun()}
      >
        {busy ? <Spinner /> : <CheckCircle2Icon size={16} />}
      </Button>
      {preview && preview.signals.length > 0 && (
        <AnchoredPopover
          open
          anchorRef={triggerRef}
          onClose={() => setPreview(null)}
          width={320}
          className="flex flex-col gap-2 overflow-hidden rounded-xl border bg-popover p-3 text-left text-popover-foreground shadow-modal-small"
        >
          <span className="text-ui-body font-medium text-foreground">
            {t("chat.masteryPreviewTitle")}
          </span>
          <span className="text-ui-caption leading-snug text-ui-muted">
            {preview.summary}
          </span>
          <span className="flex max-h-32 flex-col gap-1 overflow-y-auto">
            {preview.signals.map((signal) => (
              <span
                key={signal.key}
                className="rounded-md bg-muted px-2 py-1.5 text-ui-caption leading-snug text-foreground"
              >
                <span className="font-medium">{signal.label}</span>
                <span className="ml-1 text-ui-muted">({signal.type})</span>
                <span className="mt-0.5 block truncate text-ui-muted">
                  {signal.example}
                </span>
              </span>
            ))}
          </span>
          <span className="flex justify-end gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7"
              disabled={applying}
              onClick={() => setPreview(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-7"
              disabled={applying}
              onClick={() => void applyRun()}
            >
              {applying ? <Spinner /> : <CheckCircle2Icon size={14} />}
              {t("chat.masteryPreviewApply")}
            </Button>
          </span>
        </AnchoredPopover>
      )}
      {message && (
        <span className="max-w-44 truncate text-ui-caption text-success">
          {message}
        </span>
      )}
      {error && (
        <span
          className="max-h-24 max-w-72 overflow-auto whitespace-pre-wrap break-words text-ui-caption text-destructive [overflow-wrap:anywhere]"
          role="alert"
        >
          {error}
        </span>
      )}
    </span>
  );
}

/** What the keyboard can do with the latest reply. Missing: not available here. */
export interface LatestReplyActions {
  explain?: () => void;
  ideas?: () => void;
  bilingual?: () => void;
  readingGuide?: () => void;
  speak?: () => void;
}

export type RegisterLatestReply = (
  turnId: string,
  actions: RefObject<LatestReplyActions> | null,
) => void;

// One AI reply: text (original / bilingual) + action row. Actions rest until the
// reply is hovered or focused; only the latest one keeps them on screen.
// Bilingual view is generated on demand and replaces the original; clicking again restores it.
// Key invariant: TTS always reads the original (target-language) text; SpeakButton always receives the raw text.
type PartnerReplyProps = {
  conversationId: string;
  turnId: string;
  text: string;
  autoOpen?: boolean;
  /** Drill turnActions allow-list: restricts (never re-enables) the variant preset's reply actions. */
  allowedActions?: readonly string[];
  /** The learner is about to answer this reply and may see ways to do it. */
  canShowIdeas?: boolean;
  /** Fired once on the user's first manual open of explain/bilingual (signals comprehension difficulty; auto-open doesn't count). */
  onFirstExplain?: () => void;
  onFirstBilingual?: () => void;
  onLayoutChange?: () => void;
  /** When provided, offers "Regenerate reply" (only attached to the latest reply). */
  onRegenerate?: () => void;
  persona?: PersonaSpeechProfile & { id: string; name: string; icon: string };
  /** Provided for the latest reply only. */
  registerLatest?: RegisterLatestReply;
};

// Drill turnActions: an action stays visible only when the variant preset shows it AND (no allow-list
// or the list contains it). Listing can only restrict — it never re-enables a preset-hidden action.
function drillActionAllowed(
  allowed: readonly string[] | undefined,
  action: "explain" | "bilingual" | "redo" | "branch",
  presetDefault: boolean,
): boolean {
  return presetDefault && (allowed === undefined || allowed.includes(action));
}

export const PartnerReply = memo(function PartnerReply({
  conversationId,
  turnId,
  text,
  autoOpen = false,
  allowedActions,
  canShowIdeas = false,
  onFirstExplain,
  onFirstBilingual,
  onLayoutChange,
  onRegenerate,
  persona,
  registerLatest,
}: PartnerReplyProps) {
  const { t } = useTranslation();
  const { actionLabels, targetLanguage, nativeLanguage } = useConfig();
  useKeybindings();
  // BCP-47 tags so the reply renders with the right regional glyphs (Han unification: zh vs ja) and the
  // bilingual gloss keeps the native language's glyphs. Empty (unknown language) → inherit the document.
  const targetLang = languageToBcp47(targetLanguage) || undefined;
  const nativeLang = languageToBcp47(nativeLanguage) || undefined;
  // One open custom-transformer panel at a time within this reply. Bilingual reading
  // replaces the bubble text in place, so it is not part of this coordination.
  const [activePanelId, setActivePanelId] = useState<ActivePanelId>(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<string | null>(null); // bilingual Markdown
  const [open, setOpen] = useState(false); // whether bilingual view is shown
  const [readingGuideOpen, setReadingGuideOpen] = useState(false);
  const [error, setError] = useState<DisplayError | null>(null);
  const didAutoOpen = useRef(false);
  const prevTextRef = useRef(text);
  const latest = !!registerLatest;
  const latestActionsRef = useRef<LatestReplyActions>({});
  const speakRef = useRef<(() => void) | null>(null);
  const lookupOpenedRef = useRef(false);
  // Custom reply transformers: per-reply buttons. "replace" mode shares the bubble with bilingual, so activating
  // one closes the other (onReplaceActivate closes bilingual; bilingual's toggle clears replace).
  const replyTransformers = useReplyTransformers({
    stage: "ai_reply",
    turnId,
    text,
    activePanelId,
    setActivePanelId,
    onLayoutChange,
    onReplaceActivate: () => setOpen(false),
  });
  // When a transformer capability is "deleted" (hidden), its trigger button is also hidden.
  const bilingualHidden =
    isAgentHidden("builtin:transformer:bilingual") ||
    !drillActionAllowed(allowedActions, "bilingual", true);
  const canExplain =
    !isAgentHidden("builtin:transformer:explain") &&
    drillActionAllowed(allowedActions, "explain", true);
  const readingGuideAvailable = supportsReadingGuide(targetLanguage);
  const showReadingGuide = readingGuideOpen && readingGuideAvailable;
  const readingGuidePlugins: Options["remarkPlugins"] = showReadingGuide
    ? [remarkReadingGuide(targetLanguage)]
    : undefined;
  const bilingualPlugins: Options["remarkPlugins"] = showReadingGuide
    ? [
        [remarkBilingual, { lang: nativeLang }],
        remarkReadingGuide(targetLanguage),
      ]
    : [[remarkBilingual, { lang: nativeLang }]];
  const registerSpeakTrigger = useCallback((trigger: (() => void) | null) => {
    speakRef.current = trigger;
  }, []);
  const detail = useReplyDetail({
    conversationId,
    turnId,
    text,
    canExplain,
    canShowIdeas,
    onFirstExplain,
  });

  // When a reply is replaced by "Regenerate", the old bilingual view no longer corresponds to it
  // — collapse and reset. Skip on first mount to avoid fighting with autoOpen.
  useEffect(() => {
    if (prevTextRef.current === text) return;
    prevTextRef.current = text;
    setOpen(false);
    setReadingGuideOpen(false);
    setView(null);
    setError(null);
  }, [text]);

  useEffect(() => {
    if (!readingGuideAvailable) setReadingGuideOpen(false);
  }, [readingGuideAvailable]);

  async function generate() {
    setLoading(true);
    setError(null);
    setView(null);
    try {
      setView(await bilingualReply(text, conversationId));
    } catch (e) {
      setError(describeError(e, t));
    } finally {
      setLoading(false);
    }
  }

  function toggle() {
    if (loading) return;
    if (!view && !error) {
      replyTransformers.clearReplace(); // bilingual and "replace" transformers both own the bubble
      setOpen(true);
      onFirstBilingual?.(); // user explicitly requested bilingual → comprehension-difficulty signal
      void generate();
      return;
    }
    const next = !open;
    if (next) replyTransformers.clearReplace();
    setOpen(next);
  }

  function toggleReadingGuide() {
    setReadingGuideOpen((prev) => !prev);
  }

  latestActionsRef.current = {
    explain: canExplain ? () => detail.toggle("explain") : undefined,
    ideas: canShowIdeas ? () => detail.toggle("ideas") : undefined,
    bilingual: bilingualHidden ? undefined : toggle,
    readingGuide: readingGuideAvailable ? toggleReadingGuide : undefined,
    speak: () => speakRef.current?.(),
  };
  useEffect(() => {
    if (!registerLatest) return;
    registerLatest(turnId, latestActionsRef);
    return () => registerLatest(turnId, null);
  }, [registerLatest, turnId]);

  // When "auto-open bilingual reading" is enabled in settings, a new reply expands and generates once on mount.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run once when autoOpen flips, guarded by didAutoOpen ref; adding generate would re-fire every render
  useEffect(() => {
    if (autoOpen && !didAutoOpen.current && !bilingualHidden) {
      didAutoOpen.current = true;
      setOpen(true);
      void generate();
    }
  }, [autoOpen, bilingualHidden]);

  useEffect(() => {
    if (open || loading || view || error) onLayoutChange?.();
  }, [open, loading, view, error, onLayoutChange]);

  const showBilingual = open && !!view;
  const showBilingualError = open && !!error;
  const bilingualOn = showBilingual || showBilingualError;
  // Shortcuts act on the latest reply, so only its tooltips mention them.
  const hint = (label: string, action: AppActionId) => ({
    title: latest ? actionShortcutTitle(label, action) : label,
    "aria-label": label,
    "aria-keyshortcuts": latest ? actionAriaKeyshortcuts(action) : undefined,
  });

  return (
    <div
      className="message-row flex max-w-none flex-col items-start gap-1 self-stretch"
      data-latest={latest}
    >
      <div
        className="self-stretch py-0.5 text-foreground"
        data-selectable-context
      >
        {replyTransformers.replaceMarkdown ? (
          <Markdown lang={targetLang} remarkPlugins={readingGuidePlugins}>
            {replyTransformers.replaceMarkdown}
          </Markdown>
        ) : showBilingual && view ? (
          <Markdown
            className="bilingual"
            lang={targetLang}
            remarkPlugins={bilingualPlugins}
          >
            {view}
          </Markdown>
        ) : (
          <Markdown lang={targetLang} remarkPlugins={readingGuidePlugins}>
            {text}
          </Markdown>
        )}
        {showBilingualError && (
          <AiErrorNotice
            error={error}
            className="mt-2"
            onRetry={() => void generate()}
            retrying={loading}
          />
        )}
      </div>
      <div className="quiet-actions -ml-2">
        {canExplain && (
          <Button
            type="button"
            variant="action"
            size="action"
            data-active={detail.isOpen("explain")}
            aria-expanded={detail.isOpen("explain")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => detail.toggle("explain", event)}
            {...hint(
              t("replyExplanation.explain"),
              "toggle-latest-explanation",
            )}
          >
            <BookOpenIcon className="size-4" />
            {actionLabels && (
              <span data-compact-label>{t("replyExplanation.explain")}</span>
            )}
          </Button>
        )}
        {!bilingualHidden && (
          <Button
            type="button"
            variant="action"
            size="action"
            data-active={bilingualOn}
            onClick={toggle}
            disabled={loading}
            aria-pressed={bilingualOn}
            aria-busy={loading}
            {...hint(t("chat.bilingualTitle"), "toggle-latest-bilingual")}
          >
            {loading ? (
              <Spinner className="size-4 border-transparent border-t-current" />
            ) : (
              <LanguagesIcon className="size-4" />
            )}
            {actionLabels && (
              <span data-compact-label>{t("chat.bilingualReading")}</span>
            )}
          </Button>
        )}
        <SpeakButton
          text={text}
          speechProfile={persona}
          registerTrigger={latest ? registerSpeakTrigger : undefined}
          shortcutLabel={
            latest ? actionShortcutLabel("speak-latest-reply") : undefined
          }
          ariaKeyShortcuts={
            latest ? actionAriaKeyshortcuts("speak-latest-reply") : undefined
          }
        />
        {canShowIdeas && (
          <Button
            type="button"
            variant="action"
            size="action"
            data-active={detail.isOpen("ideas")}
            aria-expanded={detail.isOpen("ideas")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => detail.toggle("ideas", event)}
            {...hint(t("replyIdeas.title"), "toggle-reply-ideas")}
          >
            <LightbulbIcon className="size-4" />
            <span data-compact-label>{t("replyIdeas.title")}</span>
          </Button>
        )}
        <ReplyTransformerButtons items={replyTransformers.items} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="action"
              size="action"
              title={t("sidebar.moreActions")}
              aria-label={t("sidebar.moreActions")}
            >
              <MoreHorizontalIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="min-w-44"
            onCloseAutoFocus={(event) => {
              // The lookup field takes focus instead of the menu's button.
              if (lookupOpenedRef.current) event.preventDefault();
              lookupOpenedRef.current = false;
            }}
          >
            <DropdownMenuItem
              onSelect={() => void navigator.clipboard.writeText(text)}
            >
              <CopyIcon size={16} />
              {t("common.copy")}
            </DropdownMenuItem>
            {!isAgentHidden("builtin:transformer:translate") && (
              <DropdownMenuItem
                onSelect={() => {
                  lookupOpenedRef.current = true;
                  emitAppEvent("lookup-requested", {
                    term: "",
                    context: text,
                    conversationId,
                    turnId,
                    focus: true,
                  });
                }}
              >
                <TextSearchIcon size={16} />
                {t("lookup.title")}
              </DropdownMenuItem>
            )}
            {readingGuideAvailable && (
              <DropdownMenuItem onSelect={toggleReadingGuide}>
                {showReadingGuide ? (
                  <CheckIcon size={16} />
                ) : (
                  <BookOpenTextIcon size={16} />
                )}
                {t("chat.readingGuide")}
              </DropdownMenuItem>
            )}
            {onRegenerate && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onRegenerate}>
                  <RefreshCwIcon size={16} />
                  {t("chat.regenerateReply")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ReplyTransformerPanels items={replyTransformers.items} />
      {detail.element}
    </div>
  );
}, arePartnerReplyPropsEqual);

// "More natural" rewrite: only for pure target-language turns; returned only when it exists
// and differs from the corrected sentence, otherwise null. Shown directly inside the user bubble.
function idiomaticText(analysis: TutorAnalysis | null): string | null {
  if (!analysis || analysis.expression_gap) return null;
  const natural = analysis.natural?.trim();
  if (!natural) return null;
  const corrected = analysis.corrected?.trim();
  return natural === corrected ? null : natural;
}

export function hasLearningFeedback(turn: ChatTurn): boolean {
  const analysis = turn.analysis;
  if (!analysis) return false;
  if (analysis.expression_gap) return true;
  if (analysis.issues.length > 0) return true;
  const corrected = analysis.corrected?.trim();
  const natural = analysis.natural?.trim();
  const userText = turn.userText.trim();
  return (
    (!!corrected && corrected !== userText) ||
    (!!natural && natural !== userText)
  );
}

// Secondary actions for a learner message. TTS prefers the "more natural" rewrite and
// falls back to the corrected sentence. Native/mixed turns (expression_gap) have
// no target-language sentence to read, so speak is hidden.
function UserMessageActions({
  turn,
  natural,
  onEditFrom,
  onRedo,
  onTurnAction,
  editDisabled = false,
  showConversationActions = true,
}: {
  turn: ChatTurn;
  /** The rewrite under the sentence, when there is one to show or hide. */
  natural?: { text: string; shown: boolean; onToggle: () => void };
  onEditFrom: () => void;
  onRedo?: () => void;
  // Registry-driven contextual actions (e.g. turn into a lesson or a custom action).
  onTurnAction: (actionId: string) => void;
  // "Edit from here" is disabled while any turn is being graded — truncation would discard in-flight analysis.
  editDisabled?: boolean;
  // Drill modes can hide conversation-level actions that do not apply there.
  showConversationActions?: boolean;
}) {
  const { t } = useTranslation();
  const analysis = turn.analysis;
  const canSpeak = !!analysis && !analysis.expression_gap;
  const conversationActions = showConversationActions
    ? getActions("turn").filter((action) => isAgentEnabled(action.id))
    : [];
  return (
    <>
      {canSpeak && (
        <SpeakButton
          text={natural?.text ?? (analysis.corrected?.trim() || turn.userText)}
        />
      )}
      {onRedo && (
        <Button
          type="button"
          variant="action"
          size="action"
          title={t("chat.redo")}
          aria-label={t("chat.redo")}
          onClick={onRedo}
        >
          <RotateCcwIcon size={16} />
        </Button>
      )}
      <EditFromHereButton onClick={onEditFrom} disabled={editDisabled} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="action"
            size="action"
            title={t("sidebar.moreActions")}
            aria-label={t("sidebar.moreActions")}
          >
            <MoreHorizontalIcon size={16} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuItem
            onSelect={() => void navigator.clipboard.writeText(turn.userText)}
          >
            <CopyIcon size={16} />
            {t("common.copy")}
          </DropdownMenuItem>
          {natural && (
            <DropdownMenuItem onSelect={natural.onToggle}>
              {natural.shown ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
              {t(natural.shown ? "chat.hidePolish" : "chat.showPolish")}
            </DropdownMenuItem>
          )}
          {conversationActions.length > 0 && <DropdownMenuSeparator />}
          {conversationActions.map((action) => (
            <DropdownMenuItem
              key={action.id}
              disabled={editDisabled}
              onSelect={() => onTurnAction(action.id)}
            >
              <SparklesIcon size={16} />
              {conversationActionDisplay(action, t).label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

// One user turn: the sentence as it was said, its correction inline, and one entry
// into the full correction on the right.
type UserTurnProps = {
  turn: ChatTurn;
  conversationId: string;
  learningMode: boolean;
  // Practice sub-mode driving which actions apply: dictation hides "more natural"
  // and conversation actions; quickfire and review_drill hide conversation actions.
  // undefined = ordinary practice (all actions).
  variant?: "quickfire" | "dictation" | "review_drill";
  /** Drill turnActions allow-list: restricts (never re-enables) the variant preset's reply actions. */
  allowedActions?: readonly string[];
  onEditFrom: () => void;
  /** "Say it again": re-produce the corrected meaning from memory as a fresh graded turn — the absorption step
   *  after a correction. Undefined hides the action (lessons, sentence drills). */
  onRedo?: () => void;
  onRetryCorrection?: (turnId: string) => void;
  onTurnAction: (actionId: string) => void;
  onLayoutChange?: () => void;
  editDisabled?: boolean;
};

const USER_ROW =
  "message-row flex max-w-[min(88%,520px)] flex-col items-end gap-1 self-end";
const USER_BUBBLE =
  "user-bubble whitespace-pre-wrap px-3.5 py-2.5 text-ui-chat text-foreground";

export const UserTurn = memo(function UserTurn({
  turn,
  conversationId,
  learningMode,
  variant,
  allowedActions,
  onEditFrom,
  onRedo,
  onRetryCorrection,
  onTurnAction,
  onLayoutChange,
  editDisabled = false,
}: UserTurnProps) {
  const { t } = useTranslation();
  // One open custom-transformer panel at a time within this message.
  const [activePanelId, setActivePanelId] = useState<ActivePanelId>(null);
  const [naturalShown, setNaturalShown] = useState(true);
  const detailId = `turn:${turn.id}:correction`;
  const detailOpen = useDetailVisibility(detailId) === "top";
  // Dictation transcribes a fixed target sentence: there is no "more natural" rendering of the learner's attempt.
  const idiomatic =
    variant === "dictation" ? null : idiomaticText(turn.analysis);
  const feedback = {
    text: turn.userText,
    analysis: turn.analysis,
    proseFeedback: turn.analysisProse,
    diagnostic: turn.analysisDiagnostic,
    natural: idiomatic,
  };
  const redo =
    onRedo &&
    hasLearningFeedback(turn) &&
    drillActionAllowed(allowedActions, "redo", variant !== "dictation")
      ? () => {
          // Saying it from memory means the answer goes away first.
          closeDetail();
          onRedo();
        }
      : undefined;
  // Custom transformers whose stage is the user's own message: per-turn buttons under this bubble.
  // (replace mode is gated out for this stage in the editor, so replaceMarkdown is left unwired here.)
  const userTransformers = useReplyTransformers({
    stage: "user_message",
    turnId: turn.id,
    text: turn.userText,
    // Off-record (/btw) and prompt-macro turns are directives, not learner output — no transformers there.
    enabled: !turn.excludeFromContext && !turn.displayText,
    activePanelId,
    setActivePanelId,
    onLayoutChange,
  });
  // Off-record turn (/btw): dashed bubble + "not in context" label; no grading or correction/branch actions.
  if (turn.excludeFromContext) {
    return (
      <div className={USER_ROW}>
        <div
          className={`${USER_BUBBLE} border border-dashed`}
          data-selectable-context
        >
          {turn.userText}
        </div>
        <div className="-mr-2 flex items-center">
          <span className="quiet-actions">
            <EditFromHereButton onClick={onEditFrom} disabled={editDisabled} />
          </span>
          <span className="px-2 text-ui-meta text-ui-muted">
            {t("chat.btwLabel")}
          </span>
        </div>
      </div>
    );
  }
  // Prompt-macro turn (/topic, /learn, /surprise): show the verbatim command (not the expanded prompt fed to the
  // agent), with no grading / "more natural" / branch actions — it's a directive, not learner output.
  if (turn.displayText) {
    return (
      <div className={USER_ROW}>
        <div className={USER_BUBBLE} data-selectable-context>
          {turn.displayText}
        </div>
        <div className="quiet-actions -mr-2">
          <EditFromHereButton onClick={onEditFrom} disabled={editDisabled} />
        </div>
      </div>
    );
  }
  if (learningMode) {
    return (
      <div className={USER_ROW}>
        <div className={USER_BUBBLE} data-selectable-context>
          {turn.userText}
        </div>
        <div className="-mr-2 flex items-center gap-0.5">
          <span className="quiet-actions">
            <EditFromHereButton onClick={onEditFrom} disabled={editDisabled} />
            <ReplyTransformerButtons items={userTransformers.items} />
          </span>
          <LessonMasteryButton
            conversationId={conversationId}
            turnId={turn.id}
            disabled={editDisabled || !!turn.copiedFromTurnId}
            onChanged={onLayoutChange}
          />
        </div>
        <ReplyTransformerPanels items={userTransformers.items} />
      </div>
    );
  }
  return (
    <div className={USER_ROW}>
      <div className={USER_BUBBLE} data-selectable-context>
        <div data-selectable-context>
          <UserSentence text={turn.userText} analysis={turn.analysis} />
        </div>
        {idiomatic && naturalShown && (
          <div
            className="mt-2 border-t pt-2 text-ui-body leading-relaxed text-ui-muted"
            data-selectable-context
          >
            {idiomatic}
          </div>
        )}
      </div>
      <div className="-mr-2 flex items-center justify-end gap-0.5">
        <span className="quiet-actions">
          <UserMessageActions
            turn={turn}
            natural={
              idiomatic
                ? {
                    text: idiomatic,
                    shown: naturalShown,
                    onToggle: () => setNaturalShown((shown) => !shown),
                  }
                : undefined
            }
            onEditFrom={onEditFrom}
            onRedo={redo}
            onTurnAction={onTurnAction}
            editDisabled={editDisabled}
            showConversationActions={drillActionAllowed(
              allowedActions,
              "branch",
              variant === undefined,
            )}
          />
          <ReplyTransformerButtons items={userTransformers.items} />
        </span>
        <CorrectionEntry
          feedback={feedback}
          pending={!!turn.analysisPending}
          error={turn.analysisError}
          open={detailOpen}
          onOpen={(event) =>
            detailOpen
              ? closeDetail()
              : openDetail(detailId, { focus: event.detail === 0 })
          }
          onRetry={
            onRetryCorrection ? () => onRetryCorrection(turn.id) : undefined
          }
        />
      </div>
      <ReplyTransformerPanels items={userTransformers.items} />
      <Detail
        id={detailId}
        conversationId={conversationId}
        turnId={turn.id}
        title={t("corrections.title")}
      >
        <CorrectionDetail
          turnId={turn.id}
          feedback={feedback}
          footer={
            redo && (
              <Button
                variant="outline"
                size="sm"
                className="w-fit"
                onClick={redo}
              >
                <RotateCcwIcon className="size-3.5" />
                {t("chat.redo")}
              </Button>
            )
          }
        />
      </Detail>
    </div>
  );
}, areUserTurnPropsEqual);

// Tracks which derived-conversation context panels have been seen; first visit expands, subsequent visits collapse.
const DERIVED_BANNER_SEEN_KEY = "lang-agent.derivedBannerSeen";

function hasSeenDerivedBanner(id: string): boolean {
  try {
    const arr = JSON.parse(
      localStorage.getItem(DERIVED_BANNER_SEEN_KEY) ?? "[]",
    );
    return Array.isArray(arr) && arr.includes(id);
  } catch {
    return false;
  }
}

function markDerivedBannerSeen(id: string): void {
  try {
    const arr = JSON.parse(
      localStorage.getItem(DERIVED_BANNER_SEEN_KEY) ?? "[]",
    );
    const list: string[] = Array.isArray(arr) ? arr : [];
    if (!list.includes(id)) {
      list.push(id);
      // Cap size to prevent unbounded growth.
      localStorage.setItem(
        DERIVED_BANNER_SEEN_KEY,
        JSON.stringify(list.slice(-200)),
      );
    }
  } catch {
    // localStorage unavailable — degrades gracefully to always-expanded.
  }
}

// Banner at the top of a derived conversation showing the context the Agent generated
// (scenario, roles, difficulty, continuity, etc.). Expanded on first visit, collapsed after.
// Lets the user understand where this conversation came from and what settings drove it.
export function DerivedContextBanner({
  conversationId,
  context,
  label,
}: {
  conversationId: string;
  context: NewConversationContext;
  label?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(() => !hasSeenDerivedBanner(conversationId));
  useEffect(() => {
    markDerivedBannerSeen(conversationId);
  }, [conversationId]);
  const rows: [string, string][] = [
    [t("chat.context.scenario"), context.scenario],
    [t("chat.context.userRole"), context.userRole],
    [t("chat.context.aiRole"), context.aiRole],
    [t("chat.context.difficulty"), context.difficulty],
    [t("chat.context.continuity"), context.continuitySummary],
    [t("chat.context.opening"), context.openingInstruction],
    [t("chat.context.constraints"), context.constraints.join(" / ")],
  ];
  return (
    <div className="rounded-lg border bg-muted/40 text-ui-body">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-ui-muted transition-colors hover:text-foreground"
      >
        <span className="shrink-0" aria-hidden>
          {open ? (
            <ChevronDownIcon size={14} />
          ) : (
            <ChevronRightIcon size={14} />
          )}
        </span>
        <span className="shrink-0 text-primary" aria-hidden>
          <SparklesIcon size={14} />
        </span>
        <span className="min-w-0 flex-1 truncate">
          {label ? `${label} · ` : ""}
          {t("chat.derivedContextLabel")}
        </span>
      </button>
      {open && (
        <dl className="space-y-2 border-t px-3 py-2.5 text-foreground">
          {rows
            .filter(([, value]) => value.trim())
            .map(([key, value]) => (
              <div key={key} className="flex gap-2.5">
                <dt className="w-14 shrink-0 text-ui-muted">{key}</dt>
                <dd className="min-w-0 flex-1 leading-snug">{value}</dd>
              </div>
            ))}
        </dl>
      )}
    </div>
  );
}

// One turn = user input + partner reply + (collapsed by default) activity row.
// The activity row consolidates progressive disclosure for the turn: the center
// stays light and message-specific details expand in place on demand.
type TurnCardProps = {
  turnId: string;
  live: boolean;
  children: ReactNode;
};

export const TurnCard = memo(function TurnCard({
  turnId,
  live,
  children,
}: TurnCardProps) {
  return (
    <div
      data-turn-id={turnId}
      className={`flex flex-col gap-2${live ? " animate-message-in" : ""}`}
    >
      {children}
    </div>
  );
}, areTurnCardPropsEqual);

// NOTE: every prop added to PartnerReplyProps must be represented here (closure props at least by presence) —
// otherwise the memo silently freezes the new prop on existing turns.
function arePartnerReplyPropsEqual(
  prev: PartnerReplyProps,
  next: PartnerReplyProps,
) {
  return (
    prev.conversationId === next.conversationId &&
    prev.turnId === next.turnId &&
    prev.text === next.text &&
    prev.persona?.id === next.persona?.id &&
    prev.persona?.name === next.persona?.name &&
    prev.persona?.icon === next.persona?.icon &&
    prev.persona?.edgeVoice === next.persona?.edgeVoice &&
    prev.persona?.mimoVoice === next.persona?.mimoVoice &&
    prev.persona?.speechRate === next.persona?.speechRate &&
    prev.autoOpen === next.autoOpen &&
    prev.allowedActions === next.allowedActions &&
    prev.canShowIdeas === next.canShowIdeas &&
    Boolean(prev.onRegenerate) === Boolean(next.onRegenerate) &&
    prev.registerLatest === next.registerLatest
  );
}

// NOTE: every prop added to UserTurnProps must be represented here (closure props at least by presence) —
// otherwise the memo silently freezes the new prop on existing turns.
function areUserTurnPropsEqual(prev: UserTurnProps, next: UserTurnProps) {
  return (
    prev.turn === next.turn &&
    prev.conversationId === next.conversationId &&
    prev.learningMode === next.learningMode &&
    prev.variant === next.variant &&
    prev.allowedActions === next.allowedActions &&
    prev.editDisabled === next.editDisabled &&
    Boolean(prev.onRedo) === Boolean(next.onRedo) &&
    prev.onRetryCorrection === next.onRetryCorrection
  );
}

function areTurnCardPropsEqual(prev: TurnCardProps, next: TurnCardProps) {
  return (
    prev.turnId === next.turnId &&
    prev.live === next.live &&
    prev.children === next.children
  );
}
