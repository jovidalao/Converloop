import { LanguagesIcon, MicIcon, TextSearchIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useConfig } from "../config";
import { normalizeMasteryLanguageScope } from "../db/mastery-scope";
import {
  type Attempt,
  history,
  type Lookup,
  lookups,
  practice,
  saveLookup,
} from "../db/study";
import { useTranslation } from "../i18n";
import { emitAppEvent } from "../lib/app-events";
import { isAgentHidden } from "../runtime";
import { useConfirm } from "./confirm";
import { checkDictation } from "./dictation-diff";
import { translateForPrompt } from "./dictation-translate";
import { MicButton } from "./MicButton";
import { ShadowTake } from "./ShadowTake";
import { SpeakButton } from "./SpeakButton";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useTranslation();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      className="m-auto w-[min(32rem,90vw)] max-h-[85vh] rounded-2xl bg-card p-6 text-foreground shadow-xl backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between mb-5">
        <h2 className="font-semibold">{title}</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("common.cancel")}
          onClick={close}
        >
          <XIcon />
        </Button>
      </div>
      <div className="space-y-4 break-words">{children}</div>
    </dialog>
  );
}
type Source = { text: string; conversationId: string; turnId: string };

type Mode = Attempt["mode"];
function Exercise({
  text,
  meaning,
  mode,
  close,
}: {
  text: string;
  meaning?: string;
  mode: Mode;
  close: () => void;
}) {
  const { t } = useTranslation(),
    scope = normalizeMasteryLanguageScope(useConfig().targetLanguage);
  const [cue, setCue] = useState(meaning),
    [response, setResponse] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof checkDictation>>();
  useEffect(() => {
    if (mode !== "translate") return;
    let active = true;
    void translateForPrompt(text)
      .then((value) => {
        if (!active) return;
        if (value) setCue(value);
        else setError(t("study.failed"));
      })
      .catch(() => {
        if (active) setError(t("study.failed"));
      });
    return () => {
      active = false;
    };
  }, [text, mode, t]);
  async function check() {
    if (recording || busy || !response.trim() || result) return;
    const grade = checkDictation(text, response, {
      lenient: mode === "translate",
    });
    setError("");
    setBusy(true);
    try {
      await practice({ scope, text, mode, response, matched: grade.correct });
      setResult(grade);
    } catch {
      setError(t("study.failed"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title={t(`study.${mode}`)} close={close}>
      {mode === "shadow" ? (
        <div className="flex gap-3">
          <p className="flex-1 text-lg">{text}</p>
          <SpeakButton text={text} variant="round" />
        </div>
      ) : (
        <p className="text-lg">{cue ?? (error ? "" : t("common.loading"))}</p>
      )}
      {mode === "shadow" && (
        <ShadowTake disabled={busy} onBusy={setRecording} />
      )}
      {(cue || mode === "shadow") && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void check();
          }}
        >
          <div className="flex gap-2 items-center">
            <Input
              value={response}
              maxLength={3000}
              disabled={busy || !!result}
              placeholder={t("study.answer")}
              aria-label={t("study.answer")}
              onChange={(e) => setResponse(e.target.value)}
            />
            {!result && (
              <MicButton
                disabled={recording}
                onBusyChange={setBusy}
                onPartial={setResponse}
                onTranscript={setResponse}
                onError={setError}
              />
            )}
          </div>
          {!result && (
            <Button disabled={busy || recording || !response.trim()}>
              {t("study.check")}
            </Button>
          )}
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div className="space-y-3" aria-live="polite">
          <p className="text-ui-muted">
            {t(result.correct ? "study.match" : "study.compare")}
          </p>
          <div className="flex gap-2 items-center">
            <p className="flex-1">
              {result.expectedTokens.map((token, i) => (
                <span
                  key={`${token.text}-${i}`}
                  className={
                    token.status === "miss"
                      ? "underline decoration-amber-500 decoration-2 underline-offset-4"
                      : ""
                  }
                >
                  {token.text}{" "}
                </span>
              ))}
            </p>
            <SpeakButton text={text} />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setResult(undefined);
                setResponse("");
              }}
            >
              {t("common.retry")}
            </Button>
            <Button onClick={close}>{t("study.done")}</Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
export function PracticeButtons({ source }: { source: Source }) {
  const { t } = useTranslation(),
    [mode, setMode] = useState<Mode>();
  return (
    <div className="flex items-center gap-1">
      {!isAgentHidden("builtin:transformer:translate") && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            emitAppEvent("lookup-requested", {
              term: "",
              context: source.text,
              conversationId: source.conversationId,
              turnId: source.turnId,
              focus: true,
            })
          }
        >
          <TextSearchIcon />
          {t("lookup.title")}
        </Button>
      )}
      {(["shadow", "translate"] as const).map((m) => (
        <Button variant="ghost" size="sm" key={m} onClick={() => setMode(m)}>
          {m === "shadow" ? <MicIcon /> : <LanguagesIcon />}
          {t(`study.${m}`)}
        </Button>
      ))}
      {mode && (
        <Exercise
          text={source.text}
          mode={mode}
          close={() => setMode(undefined)}
        />
      )}
    </div>
  );
}
export function StudyList({
  scope,
  search,
  log,
  open,
  limit,
  onMore,
  onReady,
}: {
  scope: string;
  search: string;
  log: boolean;
  open: (conversationId: string, turnId?: string | null) => void;
  limit: number;
  onMore: () => void;
  /** The list has content: the page can put the reader back where they were. */
  onReady: () => void;
}) {
  const { t, locale } = useTranslation(),
    confirm = useConfirm();
  const [items, setItems] = useState<Lookup[]>(),
    [entries, setEntries] = useState<Attempt[]>([]),
    [active, setActive] = useState<Lookup>(),
    [failed, setFailed] = useState(false),
    [version, setVersion] = useState(0);
  const loaded = !!items;
  useEffect(() => {
    if (loaded) onReady();
  }, [loaded, onReady]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reload after a review or deletion.
  useEffect(() => {
    let live = true;
    setFailed(false);
    void Promise.all([lookups(), history()])
      .then(([rows, attempts]) => {
        if (live) {
          setItems(rows.filter((r) => r.targetLanguage === scope));
          setEntries(attempts.filter((r) => r.scope === scope));
        }
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [scope, version]);
  if (failed)
    return (
      <Button onClick={() => setVersion((v) => v + 1)}>
        {t("common.retry")}
      </Button>
    );
  if (!items) return <p>{t("common.loading")}</p>;
  const match = (s: string) =>
    s.toLowerCase().includes(search.trim().toLowerCase());
  const dates = new Map<string, number>();
  for (const a of entries)
    if (a.mode === "review" && !dates.has(a.text)) dates.set(a.text, a.due);
  const due = (r: Lookup) => dates.get(r.headword) ?? 0;
  const words = items
    .filter((r) => match(`${r.headword} ${r.meaning}`))
    .sort((a, b) => due(a) - due(b));
  const records = entries.filter((r) => match(`${r.text} ${r.response}`));
  const count = log ? records.length : words.length;
  return (
    <>
      {!count && (
        <p className="text-center text-ui-muted my-10">
          {t(
            search.trim()
              ? "book.noMatch"
              : log
                ? "study.noHistory"
                : "study.empty",
          )}
        </p>
      )}
      {log
        ? records.slice(0, limit).map((r) => (
            <article className="border-b py-4 space-y-2" key={r.at}>
              <div className="flex justify-between text-ui-caption text-ui-muted">
                {t(`study.${r.mode}`)} ·{" "}
                {t(r.matched ? "study.match" : "study.compare")}
                <time>{new Date(r.at).toLocaleString(locale)}</time>
              </div>
              <p className="break-words">{r.text}</p>
              {r.response !== r.text && (
                <p className="text-ui-muted break-words">{r.response}</p>
              )}
            </article>
          ))
        : words.slice(0, limit).map((r) => (
            <article
              key={r.key}
              className="rounded-2xl border bg-card mb-3 p-5 space-y-3 break-words"
            >
              <div className="flex items-center gap-2">
                <strong className="text-lg">{r.headword}</strong>
                <SpeakButton text={r.headword} />
                <span className="ml-auto text-ui-caption text-ui-muted">
                  {due(r) <= Date.now()
                    ? t("study.due")
                    : new Date(due(r)).toLocaleDateString(locale)}
                </span>
              </div>
              <details>
                <summary className="cursor-pointer text-ui-muted">
                  {t("study.reveal")}
                </summary>
                <p className="mt-2 whitespace-pre-line">{r.meaning}</p>
                <p className="mt-2 text-ui-muted">{r.sourceText}</p>
              </details>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => setActive(r)}>
                  {t("study.review")}
                </Button>
                {r.conversationID && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => open(r.conversationID as string, r.turnID)}
                  >
                    {t("book.open")}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={async () => {
                    if (
                      await confirm({
                        title: `${t("common.delete")} · ${r.headword}`,
                      })
                    ) {
                      try {
                        await saveLookup(r, true);
                        setVersion((v) => v + 1);
                      } catch {
                        setFailed(true);
                      }
                    }
                  }}
                >
                  {t("common.delete")}
                </Button>
              </div>
            </article>
          ))}
      {count > limit && (
        <Button variant="outline" onClick={onMore}>
          {t("book.more")}
        </Button>
      )}
      {active && (
        <Exercise
          mode="review"
          text={active.headword}
          meaning={active.meaning}
          close={() => {
            setActive(undefined);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </>
  );
}
