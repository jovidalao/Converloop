import {
  ChevronDownIcon,
  GraduationCapIcon,
  MessageCircleIcon,
} from "lucide-react";

import { useTranslation } from "@/i18n";
import type { DisplayError } from "@/lib/error-display";
import type { MasteryLessonTarget } from "@/lib/mastery-lesson";
import { useFocusTarget } from "@/lib/use-focus-target";
import type { Scene } from "../drills/scenes";
import { PracticeStats } from "./PracticeStats";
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
}) {
  const { t } = useTranslation();
  const focusTarget = useFocusTarget();
  const available = topics?.length
    ? topics
    : [t("newChat.weekend"), t("newChat.food"), t("newChat.recent")];
  return (
    <div className="start-suggestions">
      <div className="start-shortcuts">
        <SceneShelf
          inline
          busy={busy}
          recent={recent}
          onResume={onResume}
          onStart={onScene}
        />
        {focusTarget ? (
          <button
            type="button"
            className="start-shortcut"
            disabled={busy}
            title={t("newChat.focusGrammar")}
            onClick={() => onStartMasteryLesson(focusTarget)}
          >
            <GraduationCapIcon size={16} />
            <span className="truncate">{focusTarget.label}</span>
          </button>
        ) : (
          <button
            type="button"
            className="start-shortcut"
            title={available[0]}
            disabled={busy}
            onClick={() => onPick(available[0])}
          >
            <MessageCircleIcon size={15} />
            <span className="truncate">{available[0]}</span>
          </button>
        )}
      </div>
      <details className="start-more">
        <summary>
          {t("newChat.moreTopics")}
          {recent && ` · ${t("newChat.progress")}`}
          <ChevronDownIcon size={14} />
        </summary>
        <TopicStartScreen
          header={<span hidden />}
          recommendedLabel={t("newChat.recommendedTopics")}
          refreshLabel={t(topics?.length ? "newChat.refresh" : "book.suggest")}
          topics={available}
          refreshing={refreshing}
          error={error}
          busy={busy}
          onPick={onPick}
          onRefresh={onRefresh}
        />
        <PracticeStats />
      </details>
    </div>
  );
}
