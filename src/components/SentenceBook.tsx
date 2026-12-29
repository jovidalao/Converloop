import { ArrowUpRightIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfig } from "../config";
import { normalizeMasteryLanguageScope } from "../db/mastery-scope";
import { type Entry, loadBook } from "../db/sentence-book";
import { useTranslation } from "../i18n";
import { SpeakButton } from "./SpeakButton";
import { PracticeButtons, StudyList } from "./Study";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

// Where the learner left the book, so following a sentence into its conversation
// and coming back lands on the same line. Lasts until the app closes.
const place = {
  side: "mine" as Entry["side"] | "both" | "saved" | "history",
  search: "",
  limit: 40,
  top: 0,
};

export function SentenceBook({
  open,
}: {
  open: (conversationId: string, turnId?: string | null) => void;
}) {
  const { t } = useTranslation();
  const scope = normalizeMasteryLanguageScope(useConfig().targetLanguage);
  const [entries, setEntries] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
  const [side, setSide] = useState(place.side);
  const [search, setSearch] = useState(place.search);
  const [limit, setLimit] = useState(place.limit);
  const scroller = useRef<HTMLDivElement>(null);
  Object.assign(place, { side, search, limit });
  const restoreScroll = useCallback(() => {
    if (scroller.current) scroller.current.scrollTop = place.top;
  }, []);
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry restarts a failed read.
  useEffect(() => {
    const controller = new AbortController();
    setEntries(undefined);
    setFailed(false);
    void loadBook(scope, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setEntries(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [scope, attempt]);
  const items = useMemo(
    () =>
      entries?.filter(
        (e) =>
          (side === "both" || side === e.side) &&
          [e.text, e.original, e.title, ...e.notes]
            .join(" ")
            .toLocaleLowerCase()
            .includes(search.trim().toLocaleLowerCase()),
      ),
    [entries, side, search],
  );
  const loaded = !!items;
  useEffect(() => {
    if (loaded) restoreScroll();
  }, [loaded, restoreScroll]);
  return (
    <div
      ref={scroller}
      className="h-full overflow-auto"
      onScroll={(event) => {
        place.top = event.currentTarget.scrollTop;
      }}
    >
      <div className="mx-auto max-w-3xl p-6">
        <div className="flex flex-wrap items-center gap-2 mb-6">
          {(["mine", "partner", "both", "saved", "history"] as const).map(
            (key) => (
              <Button
                key={key}
                size="sm"
                aria-pressed={key === side}
                variant={key === side ? "default" : "ghost"}
                onClick={() => {
                  setSide(key);
                  setLimit(40);
                }}
              >
                {t(`book.${key}`)}
              </Button>
            ),
          )}
          <Input
            className="ml-auto w-52"
            aria-label={t("book.search")}
            placeholder={t("book.search")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setLimit(40);
            }}
          />
        </div>
        {side === "saved" || side === "history" ? (
          <StudyList
            key={scope + side}
            scope={scope}
            search={search}
            log={side === "history"}
            open={open}
            limit={limit}
            onMore={() => setLimit((n) => n + 40)}
            onReady={restoreScroll}
          />
        ) : failed ? (
          <Button onClick={() => setAttempt((n) => n + 1)}>
            {t("common.retry")}
          </Button>
        ) : !items ? (
          <p>{t("common.loading")}</p>
        ) : items.length === 0 ? (
          <p className="my-12 text-center text-ui-muted">
            {t(search.trim() ? "book.noMatch" : "book.empty")}
          </p>
        ) : (
          items.slice(0, limit).map((e) => (
            <article
              key={e.id + e.side}
              data-conversation-id={e.conversationId}
              data-turn-id={e.id}
              className="mb-3 rounded-2xl bg-card border p-5 flex flex-col gap-3"
            >
              <div className="flex items-start gap-3">
                <p
                  className="text-lg flex-1 whitespace-pre-wrap break-words min-w-0"
                  lang={scope}
                  data-selectable-context
                >
                  {e.text}
                </p>
                <SpeakButton text={e.text} variant="round" />
              </div>
              <PracticeButtons
                source={{
                  text: e.text,
                  turnId: e.id,
                  conversationId: e.conversationId,
                }}
              />
              {e.original && (
                <p
                  className="text-ui-muted break-words"
                  data-selectable-context
                >
                  {e.original}
                </p>
              )}
              <div className="flex flex-wrap items-start justify-between gap-2">
                {e.notes.length > 0 && (
                  <details className="flex-1">
                    <summary className="cursor-pointer text-ui-caption">
                      {t("book.explain")}
                    </summary>
                    {[...new Set(e.notes)].map((note) => (
                      <p key={note} className="mt-2 text-ui-body break-words">
                        {note}
                      </p>
                    ))}
                  </details>
                )}
                <button
                  type="button"
                  className="ml-auto flex items-center gap-1 max-w-full text-ui-caption text-ui-muted hover:text-foreground"
                  onClick={() => open(e.conversationId, e.id)}
                >
                  <span className="truncate">{e.title || t("book.open")}</span>
                  <ArrowUpRightIcon className="size-4 shrink-0" />
                </button>
              </div>
            </article>
          ))
        )}
        {side !== "saved" &&
          side !== "history" &&
          items &&
          items.length > limit && (
            <Button variant="outline" onClick={() => setLimit((n) => n + 40)}>
              {t("book.more")}
            </Button>
          )}
      </div>
    </div>
  );
}
