import { describe, expect, it } from "vitest";
import {
  buildMasteryLessonInstruction,
  buildMasteryLessonOpening,
} from "./mastery-lesson";

describe("mastery lesson prompt", () => {
  const target = {
    key: "grammar:third_person_s",
    label: "third-person singular -s",
    type: "grammar",
    original: "She work from home.",
    corrected: "She works from home.",
    explanation: "Use -s with he, she, or it in the present simple.",
  };

  it("keeps a complete interactive teaching loop in the session contract", () => {
    const prompt = buildMasteryLessonInstruction(target);
    expect(prompt).toContain("Diagnose first");
    expect(prompt).toContain("guided choice or fill-in");
    expect(prompt).toContain("sentence repair or transformation");
    expect(prompt).toContain("produced freely by the learner");
    expect(prompt).toContain("ask for a retry before advancing");
    expect(prompt).toContain("explain the rule in their own words");
    expect(prompt).toContain("Do not ask for or retain personal-life details");
    expect(prompt).toContain('"original": "She work from home."');
  });

  it("opens with one diagnostic turn instead of the entire lesson", () => {
    expect(buildMasteryLessonOpening(target)).toContain(
      "only the first diagnostic turn",
    );
  });
});
