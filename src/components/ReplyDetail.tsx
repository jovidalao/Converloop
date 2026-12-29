import { type MouseEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "@/i18n";
import {
  closeDetail,
  dropDetail,
  openDetail,
  useDetailVisibility,
} from "../lib/detail-panel";
import { type DisplayError, describeError } from "../lib/error-display";
import { cn } from "../lib/utils";
import { explainReply } from "../orchestrator";
import { Detail, DetailBody, DetailQuote, DetailSkeleton } from "./Detail";
import { Markdown } from "./Markdown";
import { ReplyIdeas } from "./ReplyIdeas";
import { AiErrorNotice } from "./ui/ai-error-notice";

export type ReplyDetailTab = "explain" | "ideas";

// Everything one reply can open on the right: its explanation and, for the reply
// the learner is about to answer, ideas for answering it. The two share a panel;
// nothing is requested until its tab is opened, and an explanation is generated
// once per reply text.
export function useReplyDetail({
  conversationId,
  turnId,
  text,
  canExplain,
  canShowIdeas,
  onFirstExplain,
}: {
  conversationId: string;
  turnId: string;
  text: string;
  canExplain: boolean;
  canShowIdeas: boolean;
  /** The learner asked for an explanation: a comprehension signal, see db/turns. */
  onFirstExplain?: () => void;
}) {
  const { t } = useTranslation();
  const id = `reply:${turnId}`;
  const visibility = useDetailVisibility(id);
  const [tab, setTab] = useState<ReplyDetailTab>("explain");
  const [ideasMounted, setIdeasMounted] = useState(false);
  const [explanation, setExplanation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<DisplayError | null>(null);
  const runRef = useRef(0);
  const textRef = useRef(text);

  // A regenerated reply invalidates its explanation, including one in flight.
  useEffect(() => {
    if (textRef.current === text) return;
    textRef.current = text;
    runRef.current++;
    setExplanation("");
    setError(null);
    setLoading(false);
    dropDetail(id);
  }, [id, text]);

  // Ideas describe the learner's next move, so they end once that move is made.
  useEffect(() => {
    if (canShowIdeas || tab !== "ideas") return;
    setTab("explain");
    setIdeasMounted(false);
    dropDetail(id);
  }, [id, canShowIdeas, tab]);

  async function explain() {
    const run = ++runRef.current;
    const current = () => runRef.current === run;
    setLoading(true);
    setError(null);
    setExplanation("");
    let acc = "";
    try {
      await explainReply(conversationId, turnId, text, (delta) => {
        if (!current()) return;
        acc += delta;
        setExplanation(acc);
      });
    } catch (cause) {
      if (current()) setError(describeError(cause, t));
    } finally {
      if (current()) setLoading(false);
    }
  }

  function show(next: ReplyDetailTab) {
    setTab(next);
    // Reopening must not mount (and possibly request) ideas nobody asked for.
    setIdeasMounted(
      (mounted) => next === "ideas" || (mounted && visibility !== "closed"),
    );
    if (next === "explain" && !loading && !explanation && !error) {
      onFirstExplain?.();
      void explain();
    }
  }

  function toggle(next: ReplyDetailTab, event?: MouseEvent) {
    if (visibility === "top" && tab === next) {
      closeDetail();
      return;
    }
    show(next);
    openDetail(id, { focus: event?.detail === 0 });
  }

  const tabs = (
    [
      ["explain", canExplain, t("replyExplanation.explain")],
      ["ideas", canShowIdeas, t("replyIdeas.title")],
    ] as const
  ).filter(([, available]) => available);

  return {
    isOpen: (which: ReplyDetailTab) => visibility === "top" && tab === which,
    toggle,
    element: (
      <Detail
        id={id}
        conversationId={conversationId}
        turnId={turnId}
        title={
          tabs.length > 1 ? (
            <div className="-ml-2 flex gap-0.5">
              {tabs.map(([key, , label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={tab === key}
                  className={cn(
                    "rounded-md px-2 py-1 text-ui-body font-medium text-ui-muted transition-colors hover:text-foreground",
                    tab === key && "bg-accent text-foreground",
                  )}
                  onClick={() => show(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            (tabs[0]?.[2] ?? "")
          )
        }
      >
        <DetailBody hidden={tab !== "explain"}>
          <DetailQuote text={text} turnId={turnId} />
          {error ? (
            <AiErrorNotice
              error={error}
              onRetry={() => void explain()}
              retrying={loading}
            />
          ) : explanation ? (
            <div
              className="text-ui-body leading-relaxed"
              data-selectable-context
            >
              <Markdown>{explanation}</Markdown>
            </div>
          ) : (
            <DetailSkeleton label={t("common.loading")} />
          )}
        </DetailBody>
        {ideasMounted && (
          <DetailBody hidden={tab !== "ideas"}>
            <DetailQuote text={text} turnId={turnId} />
            <ReplyIdeas conversationId={conversationId} />
          </DetailBody>
        )}
      </Detail>
    ),
  };
}
