import { describe, expect, it } from "vitest";
import type { TFunction } from "@/i18n";
import { BUILTIN_LESSON_SEED_DISPLAY } from "../db/learning-agents";
import { lessonDisplay } from "./lesson-display";

// Identity translator: returns the key so assertions can see which key was resolved.
const t: TFunction = (key) => key;

const SEED = BUILTIN_LESSON_SEED_DISPLAY["builtin:daily_review"];

describe("lessonDisplay", () => {
  it("localizes a built-in lesson that still matches its seed wording", () => {
    const display = lessonDisplay(
      {
        id: "builtin:daily_review",
        name: SEED.name,
        description: SEED.description,
        builtIn: 1,
      },
      t,
    );
    expect(display.name).toBe("builtinLessons.dailyReview.name");
    expect(display.description).toBe("builtinLessons.dailyReview.description");
    expect(display.intro).toBe("builtinLessons.dailyReview.intro");
  });

  it("keeps a user rename per field, still localizing untouched fields", () => {
    const display = lessonDisplay(
      {
        id: "builtin:daily_review",
        name: "My renamed review",
        description: SEED.description,
        builtIn: 1,
      },
      t,
    );
    expect(display.name).toBe("My renamed review");
    expect(display.description).toBe("builtinLessons.dailyReview.description");
  });

  it("passes custom lessons through untouched with no intro", () => {
    const display = lessonDisplay(
      {
        id: "custom-1",
        name: "Business emails",
        description: "Email drills.",
        builtIn: 0,
      },
      t,
    );
    expect(display).toEqual({
      name: "Business emails",
      description: "Email drills.",
      intro: null,
    });
  });

  it("covers every seeded built-in lesson", () => {
    for (const [id, seed] of Object.entries(BUILTIN_LESSON_SEED_DISPLAY)) {
      const display = lessonDisplay(
        { id, name: seed.name, description: seed.description, builtIn: 1 },
        t,
      );
      expect(display.name, id).toMatch(/^builtinLessons\./);
      expect(display.intro, id).toMatch(/^builtinLessons\./);
    }
  });
});
