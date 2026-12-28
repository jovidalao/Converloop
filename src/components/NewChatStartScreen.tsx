import { ArrowRightIcon, GraduationCapIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { useTranslation } from "@/i18n";
import type { DisplayError } from "@/lib/error-display";
import type { MasteryLessonTarget } from "@/lib/mastery-lesson";
import { loadConfig } from "../config";
import { getAllMastery } from "../db/mastery";
import type { Scene } from "../drills/scenes";
import { PracticeStats } from "./PracticeStats";
import { type ProviderKind, ProviderStatus } from "./ProviderStatus";
import { SceneShelf } from "./SceneShelf";
import { TopicStartScreen } from "./TopicStartScreen";

export function NewChatStartScreen({
  recent,
  onResume,
  onScene,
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
  recent?: { id: string; title: string };
  onResume?: (id: string) => void;
  onScene: (scene: Scene) => void;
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
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3 text-xl font-semibold tracking-tight text-foreground">
            <img src="/icon.png" className="size-10 rounded-xl" alt="" />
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
      refreshLabel={t(topics?.length ? "newChat.refresh" : "book.suggest")}
      topics={
        topics?.length
          ? topics
          : [t("newChat.weekend"), t("newChat.food"), t("newChat.recent")]
      }
      refreshing={refreshing}
      error={error}
      busy={busy}
      onPick={onPick}
      onRefresh={onRefresh}
    >
      <SceneShelf
        busy={busy}
        recent={recent}
        onResume={onResume}
        onStart={onScene}
      />
      <PracticeStats />
      <ProviderStatus onOpen={onOpenProviderSettings} kinds={["llm"]} />
    </TopicStartScreen>
  );
}
