import { ArrowRightIcon, GraduationCapIcon, SparklesIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { useTranslation } from "@/i18n";
import type { DisplayError } from "@/lib/error-display";
import type { MasteryLessonTarget } from "@/lib/mastery-lesson";
import { loadConfig } from "../config";
import { getAllMastery } from "../db/mastery";
import { PracticeStats } from "./PracticeStats";
import { type ProviderKind, ProviderStatus } from "./ProviderStatus";
import { TopicStartScreen } from "./TopicStartScreen";

// New-chat start page (shown on an empty practice draft): a status line with the active LLM/TTS/STT providers at the
// top (matching the other start pages), a Claude-style greeting hero (icon + a time-of-day greeting/encouragement
// line), the practice-stats card, and a set of recommended conversation-topic chips generated in the background from
// the learner's profile and recent topics. Picking a chip materializes the conversation and the AI opens the chat on
// that topic; typing a first message in the composer below starts a normal turn instead.
export function NewChatStartScreen({
  topics,
  refreshing,
  error,
  busy,
  onPick,
  onRefresh,
  onStartMasteryLesson,
  onOpenProviderSettings,
}: {
  /** null = nothing to show yet; [] = none (silently degrade to type-your-own). */
  topics: string[] | null;
  /** A fresh recommendation fetch is in flight — show the loading skeletons while there are no chips. */
  refreshing: boolean;
  error?: DisplayError | null;
  busy: boolean;
  onPick: (topic: string) => void;
  onRefresh: () => void;
  onStartMasteryLesson: (target: MasteryLessonTarget) => void;
  /** Open the settings section for the clicked provider summary item (LLM / TTS / STT). */
  onOpenProviderSettings?: (kind: ProviderKind) => void;
}) {
  const { t } = useTranslation();
  const [focusTarget, setFocusTarget] = useState<MasteryLessonTarget | null>(
    null,
  );
  const hour = new Date().getHours();
  const greeting =
    hour < 5
      ? t("newChat.greetingNight")
      : hour < 12
        ? t("newChat.greetingMorning")
        : hour < 18
          ? t("newChat.greetingAfternoon")
          : t("newChat.greetingEvening");

  useEffect(() => {
    let alive = true;
    void getAllMastery(loadConfig().targetLanguage).then((items) => {
      if (!alive) return;
      const item = items
        .filter(
          (candidate) =>
            candidate.type === "grammar" &&
            candidate.errorCount > 0 &&
            candidate.status !== "known",
        )
        .sort(
          (a, b) => b.errorCount - a.errorCount || b.lastSeenAt - a.lastSeenAt,
        )[0];
      setFocusTarget(
        item
          ? {
              key: item.key,
              label: item.label,
              type: item.type,
              example: item.example ?? undefined,
              notes: item.notes ?? undefined,
            }
          : null,
      );
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <TopicStartScreen
      header={
        // Provider status sits at the very top, matching the other start pages (training center, listening),
        // then the Claude-style greeting hero below it.
        <div className="flex flex-col gap-4">
          <ProviderStatus onOpen={onOpenProviderSettings} />
          <div className="flex items-center gap-2 text-ui-title font-semibold text-foreground">
            <SparklesIcon className="size-5 shrink-0 text-primary" />
            {greeting}
          </div>
          {focusTarget && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onStartMasteryLesson(focusTarget)}
              className="group flex w-full items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-3 text-left transition-colors hover:border-primary/35 hover:bg-primary/10 disabled:opacity-50"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <GraduationCapIcon className="size-4.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-ui-caption font-medium text-primary">
                  {t("newChat.focusGrammar")}
                </span>
                <span className="block truncate text-ui-body font-medium text-foreground">
                  {focusTarget.label}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-ui-caption font-medium text-primary">
                {t("newChat.learnInChat")}
                <ArrowRightIcon className="size-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>
          )}
        </div>
      }
      recommendedLabel={t("newChat.recommendedTopics")}
      refreshLabel={t("newChat.refresh")}
      emptyLabel={t("newChat.noRecommendedTopics")}
      topics={topics}
      refreshing={refreshing}
      error={error}
      busy={busy}
      onPick={onPick}
      onRefresh={onRefresh}
    >
      <PracticeStats />
    </TopicStartScreen>
  );
}
