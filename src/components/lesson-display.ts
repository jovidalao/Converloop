import type { MessageKey, TFunction } from "@/i18n";
import {
  BUILTIN_LESSON_SEED_DISPLAY,
  type LearningAgentMeta,
} from "../db/learning-agents";

// Built-in lesson rows are seeded with English name/description (the DB row is the source of
// truth so user edits survive updates — see ensureBuiltInLearningAgents). This maps each id to
// i18n keys so the UI can show them in the interface language, per field and only while the row
// still matches its seed wording: a renamed built-in keeps the user's text.

const BUILTIN_LESSON_I18N: Record<
  string,
  { name: MessageKey; description: MessageKey; intro: MessageKey }
> = {
  "builtin:daily_review": {
    name: "builtinLessons.dailyReview.name",
    description: "builtinLessons.dailyReview.description",
    intro: "builtinLessons.dailyReview.intro",
  },
  "builtin:grammar_review": {
    name: "builtinLessons.grammarDrill.name",
    description: "builtinLessons.grammarDrill.description",
    intro: "builtinLessons.grammarDrill.intro",
  },
  "builtin:expression_gap_review": {
    name: "builtinLessons.expressionGap.name",
    description: "builtinLessons.expressionGap.description",
    intro: "builtinLessons.expressionGap.intro",
  },
};

export interface LessonDisplay {
  name: string;
  description: string;
  /** Longer preview paragraph — only built-ins have one; null for custom lessons. */
  intro: string | null;
}

export function lessonDisplay(
  lesson: Pick<LearningAgentMeta, "id" | "name" | "description" | "builtIn">,
  t: TFunction,
): LessonDisplay {
  const keys = lesson.builtIn ? BUILTIN_LESSON_I18N[lesson.id] : undefined;
  const seed = BUILTIN_LESSON_SEED_DISPLAY[lesson.id];
  if (!keys || !seed) {
    return { name: lesson.name, description: lesson.description, intro: null };
  }
  return {
    name: lesson.name === seed.name ? t(keys.name) : lesson.name,
    description:
      lesson.description === seed.description
        ? t(keys.description)
        : lesson.description,
    intro: t(keys.intro),
  };
}
