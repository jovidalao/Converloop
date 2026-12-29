import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { loadConfig, useConfig } from "../config";
import { normalizeMasteryLanguageScope } from "../db/mastery-scope";
import { lookupIdentity, lookups, saveLookup } from "../db/study";
import { useTranslation } from "../i18n";
import { type LookupRequest, onAppEvent } from "../lib/app-events";
import { openDetail } from "../lib/detail-panel";
import { type DisplayError, describeError } from "../lib/error-display";
import { languageToBcp47 } from "../lib/language";
import { revealTurn } from "../lib/reveal-turn";
import {
  createSelectionLearningItem,
  previewSelectionLearningItem,
  type SelectionLearningItemPreview,
  translateSelection,
} from "../orchestrator";
import { toPlaybackPlainText } from "../tts/playback-sentence-filter";
import { Detail, DetailBody, DetailQuote, DetailSkeleton } from "./Detail";
import { Markdown } from "./Markdown";
import { SpeakButton } from "./SpeakButton";
import { AiErrorNotice } from "./ui/ai-error-notice";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Spinner } from "./ui/spinner";

const DETAIL_ID = "lookup";
/** Longer selections are sentences: explained, but not kept as an expression. */
const MAX_TERM = 120;
const MAX_CONTEXT = 1200;

interface Result {
  term: string;
  meaning: string;
  loading: boolean;
  error: DisplayError | null;
  kept: "no" | "yes" | "failed";
}

// Saved cards are read as plain text by reviews and by the other devices.
function plainMeaning(markdown: string): string {
  return markdown
    .split("\n")
    .map(toPlaybackPlainText)
    .filter(Boolean)
    .join("\n")
    .slice(0, 2400);
}

/** The one place that explains a word or phrase, wherever it was picked. */
export function LookupDetail({
  openSource,
}: {
  openSource: (conversationId: string, turnId: string) => void;
}) {
  const { t } = useTranslation();
  const { targetLanguage } = useConfig();
  const [request, setRequest] = useState<LookupRequest>();
  const [term, setTerm] = useState("");
  const [result, setResult] = useState<Result>();
  const inputRef = useRef<HTMLInputElement>(null);
  const runRef = useRef(0);

  const search = useCallback(
    async (rawTerm: string, source: LookupRequest) => {
      const selection = rawTerm.trim();
      if (!selection) return;
      const run = ++runRef.current;
      const patch = (next: Partial<Result>) =>
        setResult((current) =>
          runRef.current === run && current ? { ...current, ...next } : current,
        );
      setResult({
        term: selection,
        meaning: "",
        loading: true,
        error: null,
        kept: "no",
      });
      const { targetLanguage, nativeLanguage } = loadConfig();
      const scope = normalizeMasteryLanguageScope(targetLanguage);
      const key = lookupIdentity(scope, selection);
      const sourceText = source.context.slice(0, MAX_CONTEXT);
      const keep = selection.length <= MAX_TERM;
      try {
        const known =
          keep &&
          (await lookups()).find(
            (card) =>
              card.key === key &&
              card.sourceText === sourceText &&
              card.nativeLanguage === nativeLanguage,
          );
        if (known) {
          patch({
            meaning: known.meaning.replace(/\n+/g, "\n\n"),
            loading: false,
            kept: "yes",
          });
          return;
        }
        let acc = "";
        const markdown = (
          await translateSelection(selection, source.context, (delta) => {
            acc += delta;
            patch({ meaning: acc });
          })
        ).trim();
        const meaning = plainMeaning(markdown);
        if (!meaning) throw new Error(t("study.failed"));
        patch({ meaning: markdown, loading: false });
        if (!keep) return;
        // Kept even if the learner has moved on: they asked and it was answered.
        const at = new Date().toISOString();
        const card = {
          headword: selection,
          kind: /\s/.test(selection) ? "phrase" : "word",
          meaning,
        };
        try {
          await saveLookup({
            ...card,
            id: crypto.randomUUID(),
            key,
            createdAt: at,
            updatedAt: at,
            lookupJSON: JSON.stringify(card),
            selection,
            sourceText,
            conversationID: source.conversationId,
            turnID: source.turnId,
            targetLanguage: scope,
            nativeLanguage,
          });
          patch({ kept: "yes" });
        } catch {
          patch({ kept: "failed" });
        }
      } catch (cause) {
        patch({ error: describeError(cause, t), loading: false });
      }
    },
    [t],
  );

  useEffect(
    () =>
      onAppEvent("lookup-requested", (next) => {
        runRef.current++;
        setRequest(next);
        setTerm(next.term);
        setResult(undefined);
        openDetail(DETAIL_ID, { nested: next.nested, focus: next.focus });
        if (next.term.trim()) void search(next.term, next);
        else requestAnimationFrame(() => inputRef.current?.focus());
      }),
    [search],
  );

  const sentence = term.length > MAX_TERM;
  const changed = term.trim() !== (result?.term ?? "");
  const lang = languageToBcp47(targetLanguage) || undefined;
  return (
    <Detail
      id={DETAIL_ID}
      conversationId={request?.conversationId}
      turnId={request?.turnId}
      title={t("lookup.title")}
    >
      {request && (
        <DetailBody>
          {sentence ? (
            <DetailQuote text={term} lang={lang} />
          ) : (
            <form
              className="flex items-center gap-1.5"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                if (changed) void search(term, request);
              }}
            >
              <Input
                ref={inputRef}
                className="min-w-0 flex-1 font-semibold"
                aria-label={t("lookup.term")}
                placeholder={t("lookup.term")}
                maxLength={MAX_TERM}
                lang={lang}
                value={term}
                onChange={(event) => setTerm(event.target.value)}
              />
              {changed ? (
                <Button size="sm" disabled={!term.trim()}>
                  {t("lookup.search")}
                </Button>
              ) : (
                result && <SpeakButton text={result.term} />
              )}
            </form>
          )}
          {!sentence && request.context.trim() !== term.trim() && (
            <DetailQuote
              text={request.context}
              turnId={request.turnId}
              lang={lang}
              onReveal={(turnId) => {
                // Asked from the sentence book: its conversation is elsewhere.
                if (!revealTurn(turnId) && request.conversationId)
                  openSource(request.conversationId, turnId);
              }}
            />
          )}
          {result?.error ? (
            <AiErrorNotice
              error={result.error}
              onRetry={() => void search(result.term, request)}
              retrying={result.loading}
            />
          ) : result?.meaning ? (
            <div
              className="text-ui-body leading-relaxed"
              data-selectable-context
            >
              <Markdown>{result.meaning}</Markdown>
            </div>
          ) : (
            result && <DetailSkeleton label={t("common.loading")} />
          )}
          {result && !result.loading && !result.error && (
            <LearningItem
              key={result.term}
              selection={result.term}
              context={request.context}
              note={
                result.kept === "yes"
                  ? t("lookup.kept")
                  : result.kept === "failed"
                    ? t("lookup.keepFailed")
                    : null
              }
            />
          )}
        </DetailBody>
      )}
    </Detail>
  );
}

// Turning a lookup into something to master is a separate, explicit step: the
// learner sees the item before it is written.
function LearningItem({
  selection,
  context,
  note,
}: {
  selection: string;
  context: string;
  note: string | null;
}) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<SelectionLearningItemPreview>();
  const [added, setAdded] = useState<string>();
  const [error, setError] = useState<DisplayError>();
  const [busy, setBusy] = useState(false);

  async function run(step: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await step();
    } catch (cause) {
      setError(describeError(cause, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t pt-4 text-ui-meta text-ui-muted">
      <div className="flex min-h-8 items-center gap-2">
        <span className="min-w-0 flex-1" role="status">
          {added ? t("lookup.added", { label: added }) : note}
        </span>
        {!preview && !added && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(async () =>
                setPreview(
                  await previewSelectionLearningItem(selection, context),
                ),
              )
            }
          >
            {busy && <Spinner className="size-3" />}
            {t("lookup.add")}
          </Button>
        )}
      </div>
      {preview && (
        <div className="flex flex-col gap-1 rounded-xl bg-muted/60 p-3.5">
          <strong className="text-ui-body text-foreground">
            {preview.label}
          </strong>
          {preview.example && <span>{preview.example}</span>}
          {preview.notes && <span>{preview.notes}</span>}
          <div className="mt-2 flex justify-end gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setPreview(undefined)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const item = await createSelectionLearningItem(preview);
                  setPreview(undefined);
                  setAdded(item.label);
                })
              }
            >
              {t("lookup.confirmAdd")}
            </Button>
          </div>
        </div>
      )}
      {error && <AiErrorNotice error={error} compact />}
    </div>
  );
}
