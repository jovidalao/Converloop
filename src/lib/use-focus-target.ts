import { useEffect, useState } from "react";
import { loadConfig } from "../config";
import { getAllMastery } from "../db/mastery";
import type { MasteryLessonTarget } from "./mastery-lesson";

/** The grammar point missed most often in the current language, or null without evidence. */
export function useFocusTarget(): MasteryLessonTarget | null {
  const [target, setTarget] = useState<MasteryLessonTarget | null>(null);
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
      setTarget(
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
  return target;
}
