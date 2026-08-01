import { LightbulbIcon, SparklesIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { splitHintParts } from "../agents/input-hints";
import type { ReplyIdeasGuide } from "../agents/reply-ideas";
import { useConfig } from "../config";
import { useTranslation } from "../i18n";
import { emitAppEvent } from "../lib/app-events";
import { type DisplayError, describeError } from "../lib/error-display";
import { languageToBcp47 } from "../lib/language";
import { getReplyIdeasForConversation } from "../orchestrator";
import { AiErrorNotice } from "./ui/ai-error-notice";

function ReplyIdeasSkeleton() {
  return (
    <div className="flex flex-col gap-5 py-5" aria-hidden>
      <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex flex-col gap-3 border-t pt-5">
          <div className="h-3 w-20 animate-pulse rounded bg-muted" />
          <div className="h-5 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-3 w-full animate-pulse rounded bg-muted" />
          <div className="h-3 w-4/5 animate-pulse rounded bg-muted" />
          <div className="h-14 w-full animate-pulse rounded-xl bg-muted/70" />
        </div>
      ))}
    </div>
  );
}

export function ReplyIdeasPanel({
  conversationId,
  anchorHint,
  onClose,
}: {
  conversationId: string;
  anchorHint: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const config = useConfig();
  const [guide, setGuide] = useState<ReplyIdeasGuide | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<DisplayError | null>(null);
  const requestRef = useRef(0);
  const anchor = splitHintParts(anchorHint);
  const targetLanguageTag = languageToBcp47(config.targetLanguage) || undefined;
  const nativeLanguageTag = languageToBcp47(config.nativeLanguage) || undefined;

  const load = useCallback(() => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    void getReplyIdeasForConversation(conversationId, anchorHint, {
      reuseCached: true,
    })
      .then((next) => {
        if (requestRef.current === requestId) {
          setGuide(next);
          emitAppEvent("reply-ideas-shown", { conversationId, anchorHint });
        }
      })
      .catch((cause) => {
        if (requestRef.current === requestId) {
          setError(describeError(cause, t));
        }
      })
      .finally(() => {
        if (requestRef.current === requestId) setLoading(false);
      });
  }, [anchorHint, conversationId, t]);

  useEffect(() => {
    setGuide(null);
    load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      id="reply-ideas-panel-content"
      className="reply-ideas-panel-content group flex h-full min-h-0 flex-col"
    >
      <header className="flex shrink-0 items-start gap-3 border-b border-border/70 px-5 py-4">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <LightbulbIcon size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-ui-title font-semibold tracking-[-0.01em] text-foreground">
            {t("replyIdeas.title")}
          </h2>
          <p className="m-0 mt-0.5 text-ui-caption leading-snug text-foreground-70">
            {t("replyIdeas.subtitle")}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-ui-muted transition-colors hover:bg-accent hover:text-foreground active:scale-[0.97]"
          aria-label={t("common.close")}
        >
          <XIcon size={15} />
        </button>
      </header>

      <div className="scrollbar-hover min-h-0 flex-1 overflow-y-auto px-5 pb-6">
        <section className="py-5">
          <div className="rounded-2xl border border-primary/15 bg-primary/[0.06] px-4 py-3.5">
            <div className="flex items-center gap-1.5 text-ui-caption font-medium text-primary">
              <SparklesIcon size={12} />
              {t("replyIdeas.basedOnHint")}
            </div>
            {anchor.cue && (
              <p
                className="m-0 mt-2 text-ui-caption font-medium text-foreground-80"
                lang={nativeLanguageTag}
                dir="auto"
              >
                {anchor.cue}
              </p>
            )}
            <p
              className="m-0 mt-1 text-ui-body font-medium leading-relaxed text-foreground"
              lang={targetLanguageTag}
              dir="auto"
            >
              {anchor.opener}
            </p>
          </div>
        </section>

        {loading && !guide && (
          <div role="status" aria-live="polite">
            <span className="sr-only">{t("replyIdeas.loading")}</span>
            <ReplyIdeasSkeleton />
          </div>
        )}

        {error && !guide && (
          <AiErrorNotice
            error={error}
            onRetry={load}
            retrying={loading}
            className="mb-5"
          />
        )}

        {guide && (
          <div className="flex flex-col">
            <p
              className="m-0 pb-5 text-ui-body leading-relaxed text-foreground-80"
              lang={nativeLanguageTag}
              dir="auto"
            >
              {guide.situationSummary}
            </p>
            {guide.directions.map((direction, index) => (
              <section
                key={`${direction.title}:${index}`}
                className="border-t border-border/70 py-5"
              >
                <div className="mb-2 flex items-center gap-2">
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-muted text-ui-caption font-semibold text-foreground-70">
                    {index + 1}
                  </span>
                  <span className="text-ui-caption font-medium text-primary">
                    {index === 0
                      ? t("replyIdeas.primaryDirection")
                      : t("replyIdeas.alternativeDirection")}
                  </span>
                </div>
                <h3
                  className="m-0 text-ui-body font-semibold leading-snug text-foreground"
                  lang={nativeLanguageTag}
                  dir="auto"
                >
                  {direction.title}
                </h3>
                <p
                  className="m-0 mt-1.5 text-ui-body leading-relaxed text-foreground-70"
                  lang={nativeLanguageTag}
                  dir="auto"
                >
                  {direction.guidance}
                </p>

                <div className="mt-3 rounded-xl bg-muted/55 px-3.5 py-3">
                  <div className="text-ui-caption font-medium text-foreground-70">
                    {t("replyIdeas.example")}
                  </div>
                  <p
                    className="m-0 mt-1 text-ui-body font-medium leading-relaxed text-foreground"
                    lang={targetLanguageTag}
                    dir="auto"
                  >
                    {direction.example}
                  </p>
                </div>

                <div className="mt-4 text-ui-caption font-semibold text-foreground-80">
                  {t("replyIdeas.usefulLanguage")}
                </div>
                <ul className="m-0 mt-2 flex list-none flex-col gap-2.5 p-0">
                  {direction.phrases.map((phrase) => (
                    <li key={phrase.expression} className="min-w-0">
                      <div
                        className="text-ui-body font-medium leading-snug text-foreground"
                        lang={targetLanguageTag}
                        dir="auto"
                      >
                        {phrase.expression}
                      </div>
                      <div
                        className="mt-0.5 text-ui-caption leading-relaxed text-foreground-70"
                        lang={nativeLanguageTag}
                        dir="auto"
                      >
                        {phrase.usage}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
