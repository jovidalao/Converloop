import { BookOpenIcon, RefreshCwIcon } from "lucide-react";
import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "@/i18n";
import { useConfig } from "../config";
import { explainReply, MissingApiKeyError } from "../orchestrator";
import { isAgentHidden } from "../runtime";
import { Markdown } from "./Markdown";
import { Button } from "./ui/button";
import { Spinner } from "./ui/spinner";

// The "Explain" button: one click streams an explanation of this reply tailored
// to what the user has mastered. Generated content stays inside the component
// (transient, not persisted), while expanded/collapsed state is coordinated by
// ChatView so only one chat panel is open at a time. `actions`: other actions
// rendered earlier on the same row (pronounce, regenerate, transformers).
export function ReplyExplanation({
  panelId,
  activePanelId,
  setActivePanelId,
  conversationId,
  turnId,
  text,
  actions,
  trailingActions,
  extraPanels,
  hideExplain = false,
  onFirstOpen,
  onLayoutChange,
  shortcutLabel,
  ariaKeyShortcuts,
  registerTrigger,
}: {
  panelId: string;
  activePanelId: string | null;
  setActivePanelId: Dispatch<SetStateAction<string | null>>;
  conversationId: string;
  turnId: string;
  text: string;
  actions?: ReactNode;
  trailingActions?: ReactNode;
  extraPanels?: ReactNode;
  /** Drill turnActions: hide the explain button for this turn (other actions stay). */
  hideExplain?: boolean;
  /** Fires once the first time the user opens the explanation (comprehension
   * signal accounting, see db/turns). */
  onFirstOpen?: () => void;
  /** Notify the parent scroll container to stick to the bottom when the
   * explanation expands or its streaming content changes. */
  onLayoutChange?: () => void;
  shortcutLabel?: string;
  ariaKeyShortcuts?: string;
  registerTrigger?: (trigger: (() => void) | null) => void;
}) {
  const { t } = useTranslation();
  const { actionLabels } = useConfig();
  const [loading, setLoading] = useState(false);
  const [explanation, setExplanation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const prevTextRef = useRef(text);
  const actionRef = useRef<() => void>(() => {});
  const open = activePanelId === panelId;

  // Once the reply is replaced by a "regenerate", the old explanation no longer
  // matches, so collapse and reset.
  useEffect(() => {
    if (prevTextRef.current === text) return;
    prevTextRef.current = text;
    setActivePanelId((current) => (current === panelId ? null : current));
    setExplanation("");
    setError(null);
  }, [panelId, setActivePanelId, text]);

  useEffect(() => {
    if (open || loading || explanation || error) onLayoutChange?.();
  }, [open, loading, explanation, error, onLayoutChange]);

  async function generate() {
    setLoading(true);
    setError(null);
    setExplanation("");
    let acc = "";
    try {
      await explainReply(conversationId, turnId, text, (d) => {
        acc += d;
        setExplanation(acc);
      });
    } catch (e) {
      setError(
        e instanceof MissingApiKeyError
          ? e.message
          : e instanceof Error
            ? e.message
            : String(e),
      );
    } finally {
      setLoading(false);
    }
  }

  function handleClick() {
    if (loading) return;
    if (!explanation && !error) {
      setActivePanelId(panelId);
      onFirstOpen?.(); // user actively requested an explanation → struggling-to-understand signal
      void generate();
      return;
    }
    setActivePanelId((current) => (current === panelId ? null : panelId));
  }
  actionRef.current = handleClick;

  const expanded = open && (explanation || error);
  // When "Reply explanation" is removed (hidden), only the explain button is
  // hidden; read-aloud / bilingual and other actions stay as usual.
  const explainHidden =
    isAgentHidden("builtin:transformer:explain") || hideExplain;
  const explainTitle = shortcutLabel
    ? `${t("replyExplanation.explainTooltip")} · ${shortcutLabel}`
    : t("replyExplanation.explainTooltip");

  useEffect(() => {
    if (!registerTrigger || explainHidden) return;
    const run = () => actionRef.current();
    registerTrigger(run);
    return () => registerTrigger(null);
  }, [registerTrigger, explainHidden]);

  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="-ml-1 flex items-center gap-0.5">
        {actions}
        {!explainHidden && (
          <Button
            type="button"
            variant="action"
            size="action"
            data-active={!!expanded}
            onClick={handleClick}
            disabled={loading}
            aria-expanded={!!expanded}
            aria-keyshortcuts={ariaKeyShortcuts}
            title={explainTitle}
          >
            <span className="inline-flex size-4 shrink-0 items-center justify-center">
              {loading ? (
                <Spinner className="size-3.5 border-transparent border-t-current" />
              ) : (
                <BookOpenIcon className="size-4" />
              )}
            </span>
            {actionLabels && (
              <span data-compact-label>{t("replyExplanation.explain")}</span>
            )}
          </Button>
        )}
        {trailingActions}
      </div>
      {open && (explanation || error) && (
        <div className="w-full animate-in rounded-lg border bg-card p-3 shadow-sm fade-in-0 slide-in-from-bottom-1 duration-300">
          {error ? (
            <div className="flex items-center gap-3">
              <span
                className="min-w-0 flex-1 text-ui-body leading-snug text-destructive"
                role="alert"
              >
                {error}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 gap-1.5"
                disabled={loading}
                onClick={() => void generate()}
              >
                <RefreshCwIcon size={14} />
                {t("common.retry")}
              </Button>
            </div>
          ) : (
            <div className="text-ui-body leading-normal text-foreground">
              <Markdown>{explanation}</Markdown>
            </div>
          )}
        </div>
      )}
      {extraPanels}
    </div>
  );
}
