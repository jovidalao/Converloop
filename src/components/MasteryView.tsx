import {
  ArrowRightIcon,
  CheckCircle2Icon,
  GitMergeIcon,
  GraduationCapIcon,
  HistoryIcon,
  MessagesSquareIcon,
  PencilIcon,
  RefreshCwIcon,
  SaveIcon,
  SearchIcon,
  SendIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type Locale, type TFunction, useTranslation } from "@/i18n";
import { type DisplayError, describeError } from "@/lib/error-display";
import type { MasteryLessonTarget } from "@/lib/mastery-lesson";
import { loadConfig } from "../config";
import type { DataEditPreview } from "../data-edit";
import {
  deleteMasteryItem,
  getAllMastery,
  getLatestCorrections,
  listMasteryEvents,
  type MasteryCorrection,
  markMasteryKnown,
  mergeMasteryItems,
  updateMasteryItem,
} from "../db/mastery";
import {
  type EvidenceContext,
  evidenceContextFromPayload,
} from "../db/mastery-logic";
import { normalizeMasteryLanguageScope } from "../db/mastery-scope";
import {
  applyMemoryProposal,
  dismissMemoryProposal,
  listPendingMemoryProposalsForTargetLanguage,
  memoryProposalOperations,
} from "../db/memory-proposals";
import type { MasteryEvent, MasteryItem, MemoryProposal } from "../db/schema";
import {
  type LearningDataAnnotation,
  listRecentLearningDataAnnotations,
} from "../db/turn-annotations";
import { onAppEvent } from "../lib/app-events";
import { findSimilarMasteryItems } from "../lib/mastery-similarity";
import {
  applyLearningDataEditPreview,
  explainMasteryPoint,
  MissingApiKeyError,
  previewLearningDataEditWithInstruction,
} from "../orchestrator";
import { useConfirm } from "./confirm";
import { Markdown } from "./Markdown";
import { AiErrorNotice } from "./ui/ai-error-notice";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Spinner } from "./ui/spinner";
import { Textarea } from "./ui/textarea";

const TYPE_LABEL: Record<string, string> = {
  vocab: "vocab",
  grammar: "grammar",
  collocation: "collocation",
  error_pattern: "error_pattern",
  expression_gap: "expression_gap",
};

const STATUS_CLASS: Record<string, string> = {
  struggling: "bg-destructive/10 text-destructive",
  learning: "bg-warning/10 text-warning",
  known: "bg-success/10 text-success",
};

const ANNOTATION_PAGE_SIZE = 50;

function ratio(item: MasteryItem): string {
  if (item.seenCount === 0) return "0/0";
  return `${item.errorCount}/${item.seenCount}`;
}

function dateLabel(ms: number, locale: Locale): string {
  return new Intl.DateTimeFormat(locale).format(new Date(ms));
}

function dateTimeLabel(ms: number, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms));
}

function matches(item: MasteryItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.label, item.key, item.example, item.notes]
    .filter(Boolean)
    .some((v) => String(v).toLowerCase().includes(q));
}

function Badge({
  children,
  className = "",
}: {
  children: string;
  className?: string;
}) {
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-ui-caption font-medium ${className}`}
    >
      {children}
    </span>
  );
}

function statusLabel(status: string | undefined, t: TFunction): string {
  if (status === "struggling") return t("mastery.status.struggling");
  if (status === "learning") return t("mastery.status.learning");
  if (status === "known") return t("mastery.status.known");
  return status ?? "";
}

function operationLabel(
  op: DataEditPreview["operations"][number],
  t: TFunction,
): string {
  if (op.action === "delete") {
    return t("mastery.operation.delete", { key: op.key });
  }
  if (op.action === "merge") {
    return t("mastery.operation.merge", {
      source: op.key,
      target: op.target_key ?? "?",
    });
  }
  if (op.action === "create") {
    return t("mastery.operation.create", {
      key: op.key,
      label: op.label ?? op.key,
      type: op.type ?? "?",
      status: statusLabel(op.status, t) || t("mastery.status.learning"),
    });
  }
  const changes: string[] = [];
  if (op.status)
    changes.push(
      t("mastery.operation.setStatus", { status: statusLabel(op.status, t) }),
    );
  if (op.label) changes.push(t("mastery.operation.setLabel", { v: op.label }));
  if (op.example !== undefined)
    changes.push(t("mastery.operation.setExample", { v: op.example ?? "" }));
  if (op.notes !== undefined)
    changes.push(t("mastery.operation.setNotes", { v: op.notes ?? "" }));
  return t("mastery.operation.update", {
    key: op.key,
    changes: changes.join("; ") || t("mastery.operation.noFieldChanges"),
  });
}
// Tones for the evidence timeline's event kinds.
const EVENT_KIND_TONE: Record<string, string> = {
  error: "bg-destructive/10 text-destructive",
  correct: "bg-success/10 text-success",
  introduced: "bg-muted text-ui-muted",
  gap: "bg-accent text-primary",
};

function evidenceContextLabel(context: EvidenceContext, t: TFunction): string {
  const modality =
    context.modality === "writing"
      ? t("mastery.history.modality.writing")
      : context.modality === "speaking"
        ? t("mastery.history.modality.speaking")
        : context.modality === "listening"
          ? t("mastery.history.modality.listening")
          : t("mastery.history.modality.reading");
  const assistance =
    context.assistance === "none"
      ? t("mastery.history.assistance.none")
      : context.assistance === "intent"
        ? t("mastery.history.assistance.intent")
        : context.assistance === "keyword"
          ? t("mastery.history.assistance.keyword")
          : context.assistance === "replay"
            ? t("mastery.history.assistance.replay")
            : context.assistance === "sentence_starter"
              ? t("mastery.history.assistance.sentence_starter")
              : context.assistance === "model"
                ? t("mastery.history.assistance.model")
                : t("mastery.history.assistance.copy");
  const elicitation =
    context.elicitation === "spontaneous"
      ? t("mastery.history.elicitation.spontaneous")
      : context.elicitation === "targeted"
        ? t("mastery.history.elicitation.targeted")
        : t("mastery.history.elicitation.review_task");
  const outcome =
    context.outcome === "correct"
      ? t("mastery.history.outcome.correct")
      : context.outcome === "partial"
        ? t("mastery.history.outcome.partial")
        : context.outcome === "error"
          ? t("mastery.history.outcome.error")
          : context.outcome === "self_repaired"
            ? t("mastery.history.outcome.self_repaired")
            : t("mastery.history.outcome.introduced");
  return [modality, assistance, elicitation, outcome].join(" · ");
}

// Evidence timeline behind one learning item: every mastery_event recorded for
// its key, newest first. Read-only — this is the audit trail that explains the
// current status/counters.
function MasteryHistory({ item }: { item: MasteryItem }) {
  const { t, locale } = useTranslation();
  const [events, setEvents] = useState<MasteryEvent[] | null>(null);

  useEffect(() => {
    let alive = true;
    void listMasteryEvents(item.key, 50, item.targetLanguage).then((rows) => {
      if (alive) setEvents(rows);
    });
    return () => {
      alive = false;
    };
  }, [item.key, item.targetLanguage]);

  if (events === null) {
    return (
      <p className="m-0 mt-2 text-ui-caption text-ui-muted">
        {t("common.loading")}
      </p>
    );
  }
  if (events.length === 0) {
    return (
      <p className="m-0 mt-2 text-ui-caption text-ui-muted">
        {t("mastery.history.empty")}
      </p>
    );
  }
  return (
    <ul className="m-0 mt-2 flex max-h-56 list-none flex-col gap-1 overflow-y-auto border-t p-0 pt-2">
      {events.map((ev) => {
        const context = evidenceContextFromPayload(ev.payloadJson);
        return (
          <li key={ev.id} className="flex items-start gap-2 py-0.5">
            <span
              className={`mt-px shrink-0 rounded-full px-1.5 py-0.5 text-ui-caption font-semibold ${
                EVENT_KIND_TONE[ev.kind] ?? "bg-muted text-ui-muted"
              }`}
            >
              {t(
                `mastery.signal.${ev.kind as "error" | "correct" | "introduced" | "gap"}`,
              )}
            </span>
            <span className="min-w-0 flex-1 text-ui-caption leading-snug">
              {(ev.evidence?.trim() || ev.note?.trim()) && (
                <span className="block truncate text-foreground">
                  {ev.evidence?.trim() || ev.note?.trim()}
                </span>
              )}
              <span className="text-ui-muted">
                {new Intl.DateTimeFormat(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(ev.createdAt))}
                {ev.source !== "tutor" &&
                  ` · ${t(`mastery.history.source.${ev.source as "review" | "manual"}`)}`}
              </span>
              {context && (
                <span className="block text-ui-muted">
                  {evidenceContextLabel(context, t)}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function MasteryRow({
  item,
  correction,
  onRefresh,
  onStartLesson,
}: {
  item: MasteryItem;
  correction?: MasteryCorrection;
  onRefresh: () => void;
  onStartLesson: (target: MasteryLessonTarget) => void;
}) {
  const { t, locale } = useTranslation();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [label, setLabel] = useState(item.label);
  const [example, setExample] = useState(item.example ?? "");
  const [notes, setNotes] = useState(item.notes ?? "");

  // On-demand explanation so the learner can understand *why* right here in
  // the data view. Generated lazily on first open and cached until regenerated.
  const [lessonOpen, setLessonOpen] = useState(false);
  const [lessonLoading, setLessonLoading] = useState(false);
  const [lessonText, setLessonText] = useState("");
  const [lessonError, setLessonError] = useState<DisplayError | null>(null);

  const generateLesson = useCallback(() => {
    setLessonLoading(true);
    setLessonError(null);
    setLessonText("");
    let acc = "";
    void explainMasteryPoint(
      {
        conversationId: null,
        label: item.label,
        type: item.type,
        evidence: item.example?.trim() || undefined,
      },
      (d) => {
        acc += d;
        setLessonText(acc);
      },
    )
      .catch((e) => setLessonError(describeError(e, t)))
      .finally(() => setLessonLoading(false));
  }, [item.label, item.type, item.example, t]);

  const toggleLesson = useCallback(() => {
    if (lessonLoading) return;
    if (!lessonText && !lessonError) {
      setLessonOpen(true);
      generateLesson();
      return;
    }
    setLessonOpen((v) => !v);
  }, [lessonLoading, lessonText, lessonError, generateLesson]);

  async function save() {
    await updateMasteryItem(
      item.key,
      { label, example, notes },
      item.targetLanguage,
    );
    setEditing(false);
    onRefresh();
  }

  async function markKnown() {
    if (
      !(await confirm({
        title: t("mastery.markKnownTitle", { label: item.label }),
        description: t("mastery.markKnownDesc"),
      }))
    )
      return;
    await markMasteryKnown(item.key, item.targetLanguage);
    onRefresh();
  }

  async function remove() {
    if (
      !(await confirm({
        title: t("mastery.deleteTitle", { label: item.label }),
        description: t("mastery.deleteDesc"),
      }))
    )
      return;
    await deleteMasteryItem(item.key, item.targetLanguage);
    onRefresh();
  }

  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {editing ? (
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="h-8 text-ui-body font-medium"
            />
          ) : (
            <div className="truncate text-ui-body font-medium">
              {item.label}
            </div>
          )}
          <div className="mt-1 truncate font-mono text-ui-caption text-ui-muted">
            {item.key}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          <Badge className="bg-muted text-ui-muted">
            {TYPE_LABEL[item.type] ?? item.type}
          </Badge>
          <Badge className={STATUS_CLASS[item.status] ?? "bg-muted"}>
            {t(
              `mastery.status.${item.status as "struggling" | "learning" | "known"}`,
            )}
          </Badge>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-ui-caption text-ui-muted">
        <span>{t("mastery.errorRatio", { ratio: ratio(item) })}</span>
        <span>
          {t("mastery.lastSeen", {
            date: dateLabel(item.lastSeenAt, locale),
          })}
        </span>
      </div>

      {editing ? (
        <div className="mt-3 grid gap-2">
          <Textarea
            value={example}
            onChange={(e) => setExample(e.target.value)}
            className="min-h-16 resize-none text-ui-body"
            placeholder={t("mastery.examplePlaceholder")}
          />
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="min-h-16 resize-none text-ui-body"
            placeholder={t("mastery.notesPlaceholder")}
          />
        </div>
      ) : correction ? (
        // Error item: show "your text → correct form" inline so the fix is visible
        // without opening the explanation.
        <div className="mt-2 grid gap-1.5 text-ui-body leading-relaxed">
          <p className="m-0 flex flex-wrap items-center gap-1.5">
            <span className="text-ui-muted line-through">
              {correction.original}
            </span>
            <ArrowRightIcon size={13} className="shrink-0 text-ui-subtle" />
            <span className="font-medium text-foreground">
              {correction.corrected}
            </span>
          </p>
          {correction.explanation && (
            <p className="m-0 whitespace-pre-wrap text-ui-caption text-ui-muted">
              {correction.explanation}
            </p>
          )}
          {item.notes && (
            <p className="m-0 whitespace-pre-wrap text-ui-muted">
              {item.notes}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-2 grid gap-1.5 text-ui-body leading-relaxed">
          {item.example && (
            <p className="m-0 whitespace-pre-wrap text-foreground">
              {item.example}
            </p>
          )}
          {item.notes && (
            <p className="m-0 whitespace-pre-wrap text-ui-muted">
              {item.notes}
            </p>
          )}
        </div>
      )}

      <div className="mt-2 flex justify-end gap-0.5">
        {editing ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mr-auto h-7 gap-1.5 px-2 text-ui-caption"
              onClick={() => {
                setEditing(false);
                setLabel(item.label);
                setExample(item.example ?? "");
                setNotes(item.notes ?? "");
              }}
              title={t("common.cancel")}
            >
              <XIcon size={15} />
            </Button>
            <Button
              type="button"
              variant="action"
              size="action"
              onClick={() => void save()}
              disabled={!label.trim()}
              title={t("common.save")}
            >
              <SaveIcon size={15} />
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="action"
              size="action"
              onClick={() =>
                onStartLesson({
                  key: item.key,
                  label: item.label,
                  type: item.type,
                  original: correction?.original,
                  corrected: correction?.corrected,
                  explanation: correction?.explanation,
                  example: item.example ?? undefined,
                  notes: item.notes ?? undefined,
                })
              }
              title={t("mastery.startLesson")}
            >
              <MessagesSquareIcon size={15} />
              {t("mastery.startLesson")}
            </Button>
            <Button
              type="button"
              variant="action"
              size="action"
              data-active={lessonOpen}
              aria-expanded={lessonOpen}
              onClick={toggleLesson}
              title={t("mastery.explanation.explain")}
            >
              <GraduationCapIcon size={15} />
            </Button>
            <Button
              type="button"
              variant="action"
              size="action"
              data-active={historyOpen}
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen((v) => !v)}
              title={t("mastery.history.toggle")}
            >
              <HistoryIcon size={15} />
            </Button>
            {item.status !== "known" && (
              <Button
                type="button"
                variant="action"
                size="action"
                onClick={() => void markKnown()}
                title={t("mastery.markKnown")}
              >
                <CheckCircle2Icon size={15} />
              </Button>
            )}
            <Button
              type="button"
              variant="action"
              size="action"
              onClick={() => setEditing(true)}
              title={t("common.edit")}
            >
              <PencilIcon size={15} />
            </Button>
            <Button
              type="button"
              variant="action"
              size="action"
              onClick={() => void remove()}
              title={t("common.delete")}
            >
              <Trash2Icon size={15} />
            </Button>
          </>
        )}
      </div>
      {lessonOpen && !editing && (
        <div className="mt-2 border-t pt-2">
          {lessonLoading && !lessonText ? (
            <span className="inline-flex items-center gap-1.5 text-ui-caption text-ui-muted">
              <Spinner />
              {t("mastery.explanation.loading")}
            </span>
          ) : lessonError ? (
            <AiErrorNotice
              error={lessonError}
              onRetry={generateLesson}
              retrying={lessonLoading}
              compact
            />
          ) : (
            <>
              <Markdown className="text-ui-body leading-relaxed">
                {lessonText}
              </Markdown>
              {!lessonLoading && (
                <button
                  type="button"
                  onClick={generateLesson}
                  className="mt-2 inline-flex items-center gap-1 text-ui-caption text-ui-muted transition-colors hover:text-foreground"
                >
                  <RefreshCwIcon size={11} />
                  {t("mastery.explanation.regenerate")}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {historyOpen && !editing && <MasteryHistory item={item} />}
    </div>
  );
}

export function MasteryView({
  onStartLesson,
  onOpenConversation,
}: {
  onOpenConversation: (conversationId: string, turnId?: string) => void;
  onStartLesson: (target: MasteryLessonTarget) => void;
}) {
  const { t, locale } = useTranslation();
  const confirm = useConfirm();
  const [targetScope] = useState(() =>
    normalizeMasteryLanguageScope(loadConfig().targetLanguage),
  );
  const [items, setItems] = useState<MasteryItem[]>([]);
  const [corrections, setCorrections] = useState<
    Map<string, MasteryCorrection>
  >(new Map());
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const [editText, setEditText] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editPreview, setEditPreview] = useState<DataEditPreview | null>(null);
  const [editResult, setEditResult] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [applyBusy, setApplyBusy] = useState(false);
  const [pendingProposals, setPendingProposals] = useState<MemoryProposal[]>(
    [],
  );
  const [observations, setObservations] = useState<LearningDataAnnotation[]>(
    [],
  );
  const [hasMoreObservations, setHasMoreObservations] = useState(false);
  const [observationsBusy, setObservationsBusy] = useState(false);
  const [proposalBusyId, setProposalBusyId] = useState<string | null>(null);
  const [agentDataMessage, setAgentDataMessage] = useState<string | null>(null);
  const [agentDataError, setAgentDataError] = useState<DisplayError | null>(
    null,
  );

  const refresh = useCallback(async () => {
    const all = await getAllMastery(targetScope);
    setItems(all);
    setCorrections(
      await getLatestCorrections(
        all.map((it) => it.key),
        targetScope,
      ),
    );
  }, [targetScope]);

  const refreshAgentData = useCallback(async () => {
    const [proposals, notes] = await Promise.all([
      listPendingMemoryProposalsForTargetLanguage(targetScope),
      listRecentLearningDataAnnotations(targetScope, ANNOTATION_PAGE_SIZE),
    ]);
    setPendingProposals(proposals);
    setObservations(notes);
    setHasMoreObservations(notes.length === ANNOTATION_PAGE_SIZE);
  }, [targetScope]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const reload = () => {
      setAgentDataError(null);
      void refreshAgentData().catch((error) => {
        setAgentDataError(describeError(error, t));
      });
    };
    reload();
    return onAppEvent("learning-data-changed", () => {
      reload();
    });
  }, [refreshAgentData, t]);

  const filtered = useMemo(
    () =>
      items.filter(
        (item) =>
          matches(item, query) &&
          (status === "all" || item.status === status) &&
          (type === "all" || item.type === type),
      ),
    [items, query, status, type],
  );

  const types = useMemo(
    () => Array.from(new Set(items.map((item) => item.type))).sort(),
    [items],
  );
  const duplicateSuggestions = useMemo(
    () =>
      findSimilarMasteryItems(
        items.filter((item) => !item.key.startsWith("listening:")),
      ),
    [items],
  );

  async function mergeSuggestion(source: MasteryItem, target: MasteryItem) {
    if (
      !(await confirm({
        title: t("mastery.mergeSuggestionTitle"),
        description: t("mastery.mergeSuggestionDescription", {
          source: source.label,
          target: target.label,
        }),
      }))
    )
      return;
    await mergeMasteryItems(source.key, target.key, source.targetLanguage);
    await refresh();
  }

  async function previewNaturalEdit() {
    const text = editText.trim();
    if (!text || editBusy) return;
    setEditBusy(true);
    setEditPreview(null);
    setEditResult(null);
    setEditError(null);
    try {
      const result = await previewLearningDataEditWithInstruction(text);
      setEditPreview(result);
      if (result.operations.length === 0) setEditResult(result.summary);
    } catch (e) {
      setEditError(
        e instanceof MissingApiKeyError
          ? e.message
          : e instanceof Error
            ? e.message
            : String(e),
      );
    } finally {
      setEditBusy(false);
    }
  }

  async function applyNaturalEditPreview() {
    if (!editPreview || applyBusy) return;
    if (
      !(await confirm({
        title: t("mastery.applyPreviewTitle"),
        description: t("mastery.applyPreviewDesc", {
          n: String(editPreview.operations.length),
        }),
      }))
    )
      return;
    setApplyBusy(true);
    setEditResult(null);
    setEditError(null);
    try {
      const result = await applyLearningDataEditPreview(editPreview);
      await refresh();
      setEditText("");
      setEditPreview(null);
      const skipped = result.skipped.length
        ? t("mastery.skippedSuffix", { items: result.skipped.join(", ") })
        : "";
      setEditResult(
        t("mastery.applied", {
          summary: result.summary,
          n: String(result.applied),
          skipped,
        }),
      );
    } catch (e) {
      setEditError(
        e instanceof MissingApiKeyError
          ? e.message
          : e instanceof Error
            ? e.message
            : String(e),
      );
    } finally {
      setApplyBusy(false);
    }
  }

  async function applyAgentProposal(id: string) {
    if (proposalBusyId) return;
    setProposalBusyId(id);
    setAgentDataMessage(null);
    setAgentDataError(null);
    try {
      const result = await applyMemoryProposal(id);
      setAgentDataMessage(
        t("mastery.agentData.proposalApplied", {
          n: String(result.applied),
        }),
      );
      await Promise.all([refresh(), refreshAgentData()]);
    } catch (e) {
      setAgentDataError(describeError(e, t));
    } finally {
      setProposalBusyId(null);
    }
  }

  async function dismissAgentProposal(id: string) {
    if (proposalBusyId) return;
    setProposalBusyId(id);
    setAgentDataMessage(null);
    setAgentDataError(null);
    try {
      await dismissMemoryProposal(id);
      await refreshAgentData();
    } catch (e) {
      setAgentDataError(describeError(e, t));
    } finally {
      setProposalBusyId(null);
    }
  }

  async function loadMoreObservations() {
    if (observationsBusy || !hasMoreObservations) return;
    setObservationsBusy(true);
    setAgentDataError(null);
    try {
      const next = await listRecentLearningDataAnnotations(
        targetScope,
        ANNOTATION_PAGE_SIZE,
        observations.length,
      );
      setObservations((current) => [...current, ...next]);
      setHasMoreObservations(next.length === ANNOTATION_PAGE_SIZE);
    } catch (e) {
      setAgentDataError(describeError(e, t));
    } finally {
      setObservationsBusy(false);
    }
  }
  return (
    <div className="flex h-full max-w-5xl flex-col overflow-y-auto px-6 pt-4 pb-6">
      <h2 className="sr-only">{t("viewTitles.mastery")}</h2>

      {(pendingProposals.length > 0 ||
        observations.length > 0 ||
        agentDataMessage ||
        agentDataError) && (
        <section className="mb-3 rounded-lg border bg-card p-3">
          <div className="text-ui-body font-semibold text-foreground">
            {t("mastery.agentData.title")}
          </div>
          <p className="m-0 mt-0.5 text-ui-caption leading-relaxed text-ui-muted">
            {t("mastery.agentData.description")}
          </p>

          {pendingProposals.length > 0 && (
            <div className="mt-3 border-t pt-3">
              <div className="mb-2 text-ui-body font-medium text-foreground">
                {t("mastery.agentData.pendingTitle", {
                  n: String(pendingProposals.length),
                })}
              </div>
              <div className="grid max-h-80 gap-2 overflow-y-auto pr-1">
                {pendingProposals.map((proposal) => (
                  <div
                    key={proposal.id}
                    className="rounded-md border bg-background px-3 py-2"
                  >
                    <div className="text-ui-body font-medium text-foreground">
                      {proposal.summary}
                    </div>
                    <div className="mt-1 grid gap-1">
                      {memoryProposalOperations(proposal).map((op, index) => (
                        <div
                          key={`${op.action}:${op.key}:${index}`}
                          className="text-ui-caption leading-snug text-ui-muted"
                        >
                          {operationLabel(op, t)}
                        </div>
                      ))}
                    </div>
                    <div className="mt-2 flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        className="h-7"
                        disabled={proposalBusyId !== null}
                        onClick={() => void applyAgentProposal(proposal.id)}
                      >
                        {proposalBusyId === proposal.id ? (
                          <Spinner />
                        ) : (
                          <CheckCircle2Icon size={14} />
                        )}
                        {t("mastery.agentData.confirm")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7"
                        disabled={proposalBusyId !== null}
                        onClick={() => void dismissAgentProposal(proposal.id)}
                      >
                        {t("mastery.agentData.dismiss")}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {observations.length > 0 && (
            <details className="mt-3 border-t pt-3">
              <summary className="cursor-pointer text-ui-body font-medium text-foreground">
                {t("mastery.agentData.observationsTitle", {
                  n: String(observations.length),
                })}
              </summary>
              <div className="mt-2 grid max-h-96 gap-2 overflow-y-auto pr-1">
                {observations.map((observation) => (
                  <div
                    key={observation.id}
                    className="rounded-md border bg-background px-3 py-2"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <div className="text-ui-body font-medium text-foreground">
                        {observation.title}
                      </div>
                      <div className="text-ui-caption text-ui-muted">
                        {dateTimeLabel(observation.turnCreatedAt, locale)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="mt-0.5 max-w-full truncate text-ui-caption text-ui-muted hover:text-foreground hover:underline"
                      onClick={() =>
                        onOpenConversation(
                          observation.conversationId,
                          observation.turnId,
                        )
                      }
                    >
                      {observation.conversationTitle || t("book.open")} ↗
                    </button>
                    <Markdown className="mt-2 text-ui-body leading-relaxed">
                      {observation.bodyMd}
                    </Markdown>
                  </div>
                ))}
                {hasMoreObservations && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="justify-self-center"
                    disabled={observationsBusy}
                    onClick={() => void loadMoreObservations()}
                  >
                    {observationsBusy && <Spinner />}
                    {t("mastery.agentData.loadMore")}
                  </Button>
                )}
              </div>
            </details>
          )}

          {agentDataMessage && (
            <p className="m-0 mt-2 text-ui-caption text-success">
              {agentDataMessage}
            </p>
          )}
          {agentDataError && (
            <AiErrorNotice
              error={agentDataError}
              onRetry={() => {
                setAgentDataError(null);
                void refreshAgentData().catch((error) => {
                  setAgentDataError(describeError(error, t));
                });
              }}
              compact
              className="mt-2"
            />
          )}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-64 flex-1 items-center gap-2 rounded-md border bg-card px-2.5">
          <SearchIcon size={15} className="text-ui-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("mastery.searchPlaceholder")}
            aria-label={t("mastery.searchPlaceholder")}
            spellCheck={false}
            className="min-w-0 flex-1 border-none bg-transparent py-2 text-ui-body outline-none placeholder:text-muted-foreground"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-9 rounded-md border bg-card px-2 text-ui-body outline-none focus-visible:border-ring"
        >
          <option value="all">{t("mastery.allStatuses")}</option>
          <option value="struggling">{t("mastery.status.struggling")}</option>
          <option value="learning">{t("mastery.status.learning")}</option>
          <option value="known">{t("mastery.status.known")}</option>
        </select>
        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="h-9 rounded-md border bg-card px-2 text-ui-body outline-none focus-visible:border-ring"
        >
          <option value="all">{t("mastery.allTypes")}</option>
          {types.map((tp) => (
            <option key={tp} value={tp}>
              {TYPE_LABEL[tp] ?? tp}
            </option>
          ))}
        </select>
      </div>

      {duplicateSuggestions.length > 0 && (
        <div className="mt-3 rounded-lg border border-warning/40 bg-warning/5 p-3">
          <div className="text-ui-body font-semibold text-foreground">
            {t("mastery.mergeSuggestions")}
          </div>
          <p className="m-0 mt-0.5 text-ui-caption text-ui-muted">
            {t("mastery.mergeSuggestionsNote")}
          </p>
          <div className="mt-2 grid gap-1.5">
            {duplicateSuggestions.map(({ source, target, score }) => (
              <div
                key={`${source.key}->${target.key}`}
                className="flex items-center gap-2 rounded-md border bg-card px-2.5 py-2"
              >
                <span className="min-w-0 flex-1 truncate text-ui-caption text-foreground">
                  {source.label}{" "}
                  <span className="font-mono text-ui-muted">
                    ({source.key})
                  </span>
                  {" → "}
                  {target.label}{" "}
                  <span className="font-mono text-ui-muted">
                    ({target.key})
                  </span>
                </span>
                <span className="shrink-0 text-ui-caption tabular-nums text-ui-muted">
                  {Math.round(score * 100)}%
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 shrink-0"
                  onClick={() => void mergeSuggestion(source, target)}
                >
                  <GitMergeIcon size={13} />
                  {t("mastery.merge")}
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-3 grid gap-2">
        {filtered.map((item) => (
          <MasteryRow
            key={item.key}
            item={item}
            correction={corrections.get(item.key)}
            onRefresh={() => void refresh()}
            onStartLesson={onStartLesson}
          />
        ))}
        {filtered.length === 0 && (
          <div className="rounded-lg border bg-card p-4 text-ui-body text-ui-muted">
            {t("mastery.empty")}
          </div>
        )}
      </div>
      <div className="mt-5 rounded-lg border bg-card p-3">
        <div className="mb-2 text-ui-body font-semibold">
          {t("mastery.naturalEditTitle")}
        </div>
        <Textarea
          value={editText}
          onChange={(e) => {
            setEditText(e.target.value);
            setEditPreview(null);
            setEditResult(null);
          }}
          placeholder={t("mastery.naturalEditPlaceholder")}
          className="min-h-24 resize-none"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="m-0 text-ui-caption leading-snug text-ui-muted">
            {t("mastery.naturalEditNote")}
          </p>
          <Button
            type="button"
            onClick={() => void previewNaturalEdit()}
            disabled={editBusy || !editText.trim()}
          >
            <SendIcon size={15} />
            {editBusy ? t("mastery.processing") : t("mastery.preview")}
          </Button>
        </div>
        {editPreview && editPreview.operations.length > 0 && (
          <div className="mt-3 rounded-md border bg-background px-3 py-2">
            <div className="text-ui-body font-medium">
              {t("mastery.previewTitle")}
            </div>
            <p className="mt-1 mb-2 text-ui-caption leading-snug text-ui-muted">
              {editPreview.summary}
            </p>
            <div className="grid max-h-48 gap-1 overflow-y-auto">
              {editPreview.operations.map((op, i) => (
                <div
                  key={`${op.action}:${op.key}:${i}`}
                  className="rounded bg-muted px-2 py-1.5 text-ui-caption leading-snug text-foreground"
                >
                  {operationLabel(op, t)}
                </div>
              ))}
            </div>
            <div className="mt-2 flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={applyBusy}
                onClick={() => setEditPreview(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={applyBusy}
                onClick={() => void applyNaturalEditPreview()}
              >
                {applyBusy ? <Spinner /> : <CheckCircle2Icon size={14} />}
                {t("mastery.applyPreview")}
              </Button>
            </div>
          </div>
        )}
        {editResult && (
          <div className="mt-2 rounded-md bg-primary/10 px-3 py-2 text-ui-body text-primary">
            {editResult}
          </div>
        )}
        {editError && (
          <div className="mt-2 rounded-md bg-destructive/15 px-3 py-2 text-ui-body text-destructive">
            {editError}
          </div>
        )}
      </div>
    </div>
  );
}
