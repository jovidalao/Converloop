import { TextCursorInputIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReplyIdeasGuide } from "../agents/reply-ideas";
import { useConfig } from "../config";
import { staticT, useTranslation } from "../i18n";
import { emitAppEvent } from "../lib/app-events";
import { type DisplayError, describeError } from "../lib/error-display";
import { languageToBcp47 } from "../lib/language";
import {
  generateInputHintsForConversation,
  getReplyIdeasForConversation,
} from "../orchestrator";
import { DetailSection, DetailSkeleton } from "./Detail";
import { SpeakButton } from "./SpeakButton";
import { AiErrorNotice } from "./ui/ai-error-notice";
import { Button } from "./ui/button";

/** Ways to answer the latest reply. The guide on screen never changes by itself. */
export function ReplyIdeas({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation();
  const config = useConfig();
  const [guide, setGuide] = useState<ReplyIdeasGuide | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<DisplayError | null>(null);
  const requestRef = useRef(0);
  const targetLang = languageToBcp47(config.targetLanguage) || undefined;
  const nativeLang = languageToBcp47(config.nativeLanguage) || undefined;

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    const current = () => requestRef.current === request;
    setLoading(true);
    setError(null);
    try {
      // The guide grows out of the composer hint. Usually that is already
      // cached; when automatic hints are off this is what asks for it.
      const [hint] = await generateInputHintsForConversation(conversationId, {
        reuseCached: true,
        throwOnError: true,
      });
      if (!current()) return;
      if (!hint) throw new Error(staticT("replyIdeas.unavailable"));
      const next = await getReplyIdeasForConversation(conversationId, hint, {
        reuseCached: true,
      });
      if (!current()) return;
      setGuide(next);
      emitAppEvent("reply-ideas-shown", { conversationId });
    } catch (cause) {
      if (current()) setError(describeError(cause, t));
    } finally {
      if (current()) setLoading(false);
    }
  }, [conversationId, t]);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  if (error)
    return (
      <AiErrorNotice
        error={error}
        onRetry={() => void load()}
        retrying={loading}
      />
    );
  if (!guide) return <DetailSkeleton label={t("replyIdeas.loading")} />;
  return (
    <>
      <p
        className="m-0 text-ui-body leading-relaxed"
        lang={nativeLang}
        dir="auto"
        data-selectable-context
      >
        {guide.situationSummary}
      </p>
      {guide.directions.map((direction, index) => (
        <article
          key={`${direction.title}:${index}`}
          className="flex flex-col gap-3 border-t pt-5"
        >
          <div className="flex flex-col gap-1" lang={nativeLang} dir="auto">
            <h3 className="m-0 text-ui-body font-semibold">
              {direction.title}
            </h3>
            <p className="m-0 text-ui-body leading-relaxed text-ui-muted">
              {direction.guidance}
            </p>
          </div>
          <div className="rounded-xl bg-muted/60 py-2 pr-2 pl-3.5">
            <p
              className="m-0 py-1 text-ui-chat leading-snug"
              lang={targetLang}
              dir="auto"
              data-selectable-context
            >
              {direction.example}
            </p>
            <div className="-ml-1.5 flex items-center gap-0.5">
              <Button
                variant="action"
                size="action"
                className="text-ui-muted hover:text-foreground"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() =>
                  emitAppEvent("draft-insert", { text: direction.example })
                }
              >
                <TextCursorInputIcon className="size-3.5" />
                {t("replyIdeas.useAsDraft")}
              </Button>
              <SpeakButton text={direction.example.replace(/_{2,}/g, "…")} />
            </div>
          </div>
          <DetailSection label={t("replyIdeas.usefulLanguage")}>
            {direction.phrases.map((phrase) => (
              <p
                key={phrase.expression}
                className="m-0 text-ui-body leading-relaxed"
              >
                <span className="font-semibold" lang={targetLang}>
                  {phrase.expression}
                </span>{" "}
                <span className="text-ui-muted" lang={nativeLang}>
                  {phrase.usage}
                </span>
              </p>
            ))}
          </DetailSection>
        </article>
      ))}
    </>
  );
}
