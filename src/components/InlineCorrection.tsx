import { CheckIcon, RefreshCwIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { type TFunction, useTranslation } from "@/i18n";
import type { Issue, TutorAnalysis } from "../agents/schema";
import { DetailBody, DetailQuote, DetailSection } from "./Detail";
import { SpeakableText } from "./SpeakButton";
import { Button } from "./ui/button";
import { Spinner } from "./ui/spinner";

type DiffSegment =
  | { kind: "same"; text: string }
  | { kind: "change"; original: string; corrected: string };

const isWordChar = (ch: string | undefined): boolean =>
  !!ch && /[\p{L}\p{N}]/u.test(ch);

// Find a span on word boundaries: when an end is a letter/digit, require a
// standalone word, so a short span (like "is") doesn't match inside a bigger
// word (like "th[is]"). Returns -1 when no valid position is found (the caller
// skips it).
function indexOfWord(hay: string, needle: string, from: number): number {
  if (!needle) return -1;
  const guardStart = isWordChar(needle[0]);
  const guardEnd = isWordChar(needle[needle.length - 1]);
  let idx = hay.indexOf(needle, from);
  while (idx !== -1) {
    const end = idx + needle.length;
    const leftOk = !guardStart || idx === 0 || !isWordChar(hay[idx - 1]);
    const rightOk = !guardEnd || end === hay.length || !isWordChar(hay[end]);
    if (leftOk && rightOk) return idx;
    idx = hay.indexOf(needle, idx + 1);
  }
  return -1;
}

// Rebuild the original sentence into an inline diff from the issues: wrong spans
// get a red strikethrough followed by the green correction. Issues that can't be
// located are skipped (they still appear in the correction detail), so it always
// renders.
export function buildDiffSegments(
  original: string,
  issues: Issue[],
): DiffSegment[] {
  type Placed = { idx: number; end: number; corrected: string };
  const placed: Placed[] = [];
  let from = 0;
  for (const iss of issues) {
    const span = iss.span_original;
    if (!span || span === iss.span_corrected) continue;
    let idx = indexOfWord(original, span, from);
    if (idx === -1) idx = indexOfWord(original, span, 0);
    if (idx === -1) continue;
    placed.push({ idx, end: idx + span.length, corrected: iss.span_corrected });
    from = idx + span.length;
  }
  placed.sort((a, b) => a.idx - b.idx);

  const segments: DiffSegment[] = [];
  let cursor = 0;
  for (const p of placed) {
    if (p.idx < cursor) continue; // overlaps, discard
    if (p.idx > cursor)
      segments.push({ kind: "same", text: original.slice(cursor, p.idx) });
    segments.push({
      kind: "change",
      original: original.slice(p.idx, p.end),
      corrected: p.corrected,
    });
    cursor = p.end;
  }
  if (cursor < original.length)
    segments.push({ kind: "same", text: original.slice(cursor) });
  return segments;
}

// Word-level diff between the original sentence and a whole corrected sentence.
// Fallback for when the tutor returns a corrected sentence but no locatable issue
// spans (empty issues, or spans that aren't verbatim substrings of the original):
// structured analysis still carries this via analysis.corrected, so mirror it here.
// Standard LCS over whitespace-preserving tokens; deleted/inserted runs coalesce
// into one change segment, with surrounding whitespace kept in "same" segments so
// sentence spacing is preserved.
export function buildWholeSentenceDiff(
  original: string,
  corrected: string,
): DiffSegment[] {
  const a = original.split(/(\s+)/).filter(Boolean);
  const b = corrected.split(/(\s+)/).filter(Boolean);
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] =
        a[i] === b[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const segments: DiffSegment[] = [];
  const pushSame = (text: string) => {
    if (!text) return;
    const last = segments[segments.length - 1];
    if (last?.kind === "same") last.text += text;
    else segments.push({ kind: "same", text });
  };
  let del = "";
  let ins = "";
  const flush = () => {
    if (!del && !ins) return;
    // Lift surrounding whitespace out of the change into "same" segments so the
    // change holds only the differing words (matches the issue-based convention).
    const ref = ins || del;
    pushSame(/^\s*/.exec(ref)![0]);
    segments.push({
      kind: "change",
      original: del.trim(),
      corrected: ins.trim(),
    });
    pushSame(/\s*$/.exec(ref)![0]);
    del = "";
    ins = "";
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      flush();
      pushSame(a[i]);
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      del += a[i++];
    } else {
      ins += b[j++];
    }
  }
  while (i < n) del += a[i++];
  while (j < m) ins += b[j++];
  flush();
  return segments;
}

export function hasCorrectedSentenceChange(
  text: string,
  analysis: TutorAnalysis | null,
): boolean {
  if (!analysis || analysis.expression_gap || analysis.issues.length > 0)
    return false;
  const corrected = analysis.corrected?.trim();
  return !!corrected && !analysis.is_correct && corrected !== text.trim();
}

// Renders diff segments as inline red strikethrough + green correction. del/ins
// are rendered conditionally so pure insertions/deletions (only in the
// whole-sentence fallback) don't leave an empty strikethrough or stray space.
function DiffView({ segments }: { segments: DiffSegment[] }) {
  return (
    <span>
      {segments.map((seg, i) =>
        seg.kind === "same" ? (
          <span key={i}>{seg.text}</span>
        ) : (
          <span key={i}>
            {seg.original && (
              <del className="text-destructive line-through decoration-destructive decoration-[1.5px]">
                {seg.original}
              </del>
            )}
            {seg.original && seg.corrected ? " " : null}
            {seg.corrected && (
              <ins className="font-semibold text-success no-underline">
                {seg.corrected}
              </ins>
            )}
          </span>
        ),
      )}
    </span>
  );
}

// A sentence in the user's bubble: shows an inline diff when there's a correction,
// otherwise plain text. Prefers the precise issue-span diff; falls back to a
// whole-sentence diff against analysis.corrected when no spans are locatable, so
// the main page never silently drops a correction present in structured analysis.
export function UserSentence({
  text,
  analysis,
}: {
  text: string;
  analysis: TutorAnalysis | null;
}) {
  // Native-language and mixed turns have no target sentence to compare with.
  if (!analysis || analysis.expression_gap) return <>{text}</>;

  // Precise issue-span diff takes priority.
  if (analysis.issues.length > 0) {
    const segments = buildDiffSegments(text, analysis.issues);
    if (segments.some((s) => s.kind === "change"))
      return <DiffView segments={segments} />;
  }

  // Fallback: the tutor corrected the sentence but the issue spans weren't
  // locatable. is_correct gates it so ignored capitalization/punctuation (which
  // flips is_correct to true) stays hidden, matching the old behavior.
  if (!analysis.is_correct) {
    const corrected = analysis.corrected?.trim();
    if (corrected && corrected !== text.trim()) {
      const segments = buildWholeSentenceDiff(text, corrected);
      if (segments.some((s) => s.kind === "change"))
        return <DiffView segments={segments} />;
    }
  }

  return <>{text}</>;
}

interface Feedback {
  text: string;
  analysis: TutorAnalysis | null;
  proseFeedback?: string | null;
  // Developer diagnostic for a degraded correction (failure chain, raw output
  // previews). Kept behind a disclosure — never shown as the error line.
  diagnostic?: string | null;
  /** The idiomatic rewrite, when it differs from the corrected sentence. */
  natural?: string | null;
}

/** Names what the detail holds, so the entry needs no icon to decode. Null: nothing to open. */
export function correctionEntryLabel(
  { text, analysis, proseFeedback, diagnostic, natural }: Feedback,
  t: TFunction,
): string | null {
  if (analysis?.expression_gap) return t("corrections.howToSay");
  if (analysis?.issues.length)
    return t("corrections.changes", { n: analysis.issues.length });
  if (hasCorrectedSentenceChange(text, analysis))
    return t("corrections.correctedSentence");
  if (natural) return t("corrections.polish");
  if ((!analysis && proseFeedback?.trim()) || diagnostic?.trim())
    return t("corrections.notes");
  return null;
}

// The part of the action row that carries content, so it never hides: the entry
// into the correction, "looks right", or a way to try again.
export function CorrectionEntry({
  feedback,
  pending,
  error,
  open,
  onOpen,
  onRetry,
}: {
  feedback: Feedback;
  pending: boolean;
  error?: string | null;
  open: boolean;
  onOpen: (event: MouseEvent) => void;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  const { analysis } = feedback;
  const label = correctionEntryLabel(feedback, t);
  const praise = analysis?.is_correct ? analysis.highlight?.trim() : "";
  if (pending && !analysis && !feedback.proseFeedback)
    return (
      <span
        className="inline-flex items-center gap-1.5 px-1.5 text-ui-meta text-ui-muted"
        aria-live="polite"
      >
        <Spinner className="size-3" />
        {t("corrections.analyzing")}
      </span>
    );
  return (
    <>
      {analysis && !label && (
        <span
          className="inline-flex items-center gap-1 px-1.5 text-ui-meta text-success-text"
          title={praise ? undefined : t("corrections.correct")}
        >
          <CheckIcon size={14} className="shrink-0" />
          {praise || (
            <span className="sr-only">{t("corrections.correct")}</span>
          )}
        </span>
      )}
      {!analysis && !pending && (
        <span
          className="flex min-w-0 items-center gap-1 text-ui-meta text-ui-muted"
          role={error ? "alert" : undefined}
        >
          {!label && (
            <span className="line-clamp-2 px-1.5" title={error ?? undefined}>
              {error || t("corrections.unavailable")}
            </span>
          )}
          {onRetry && (
            <Button
              type="button"
              variant="action"
              size="action"
              title={t("corrections.retry")}
              aria-label={t("corrections.retry")}
              onClick={onRetry}
            >
              <RefreshCwIcon className="size-3.5" />
            </Button>
          )}
        </span>
      )}
      {label && (
        <Button
          type="button"
          variant="action"
          size="action"
          className="text-ui-muted hover:text-foreground"
          data-active={open}
          aria-expanded={open}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onOpen}
        >
          {label}
        </Button>
      )}
    </>
  );
}

function IssueList({ issues }: { issues: Issue[] }) {
  const { t } = useTranslation();
  return (
    <ul className="m-0 flex list-none flex-col divide-y p-0">
      {issues.map((issue, index) => (
        <li key={index} className="flex flex-col gap-1.5 py-3.5 first:pt-0">
          <div className="flex items-baseline gap-3">
            <p
              className="m-0 min-w-0 flex-1 text-ui-chat leading-snug"
              data-selectable-context
            >
              <del className="text-destructive line-through decoration-destructive">
                {issue.span_original}
              </del>{" "}
              <ins className="font-semibold text-success no-underline">
                {issue.span_corrected}
              </ins>
            </p>
            <span className="shrink-0 text-ui-caption text-ui-muted">
              {t(`corrections.category.${issue.category}`)}
            </span>
          </div>
          <p
            className="m-0 text-ui-body leading-relaxed text-foreground-80"
            data-selectable-context
          >
            {issue.explanation}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function CorrectionDetail({
  turnId,
  feedback: { text, analysis, proseFeedback, diagnostic, natural },
  footer,
}: {
  turnId: string;
  feedback: Feedback;
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  const gap = analysis?.expression_gap;
  const corrected = analysis?.corrected?.trim();
  const template = gap?.template?.trim();
  return (
    <DetailBody>
      <DetailQuote text={text} turnId={turnId} />
      {gap && (
        <>
          <DetailSection label={t("corrections.howToSay")}>
            <SpeakableText text={gap.target_expression} />
          </DetailSection>
          <DetailSection>
            <p className="m-0 text-ui-body leading-relaxed">
              {gap.explanation}
            </p>
            {gap.usage_note?.trim() && (
              <p className="m-0 text-ui-body leading-relaxed text-ui-muted">
                {gap.usage_note.trim()}
              </p>
            )}
          </DetailSection>
          {template && template !== gap.target_expression.trim() && (
            <DetailSection label={t("corrections.expressionTemplate")}>
              <p className="m-0 text-ui-chat leading-snug">{template}</p>
            </DetailSection>
          )}
          {gap.key_items.length > 0 && (
            <DetailSection label={t("corrections.keyItems")}>
              {gap.key_items.map((item) => (
                <p key={item.text} className="m-0 text-ui-body leading-relaxed">
                  <span className="font-semibold">{item.text}</span>{" "}
                  <span className="text-ui-muted">{item.gloss}</span>
                </p>
              ))}
            </DetailSection>
          )}
        </>
      )}
      {!gap &&
        corrected &&
        !analysis?.is_correct &&
        corrected !== text.trim() && (
          <DetailSection label={t("corrections.correctedSentence")}>
            <SpeakableText text={corrected} />
          </DetailSection>
        )}
      {natural && (
        <DetailSection label={t("corrections.polish")}>
          <SpeakableText text={natural} />
        </DetailSection>
      )}
      {!!analysis?.issues.length && (
        <DetailSection
          label={t("corrections.changes", { n: analysis.issues.length })}
        >
          <IssueList issues={analysis.issues} />
        </DetailSection>
      )}
      {!analysis && proseFeedback?.trim() && (
        <DetailSection>
          <p className="m-0 whitespace-pre-wrap break-words text-ui-body leading-relaxed">
            {proseFeedback.trim()}
          </p>
          <p className="m-0 text-ui-caption text-ui-muted">
            {t("corrections.degraded")}
          </p>
        </DetailSection>
      )}
      {footer}
      {diagnostic?.trim() && (
        <details className="text-ui-caption text-ui-muted">
          <summary className="w-fit cursor-pointer select-none">
            {t("corrections.showDiagnostic")}
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-words font-mono leading-snug">
            {diagnostic.trim()}
          </pre>
        </details>
      )}
    </DetailBody>
  );
}
