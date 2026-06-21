import { describe, expect, it } from "vitest";
import {
  buildPracticePlan,
  fadeAssistance,
  strengthenAssistance,
} from "./practice-plan";

const item = {
  type: "grammar",
  status: "learning",
  seenCount: 3,
  errorCount: 1,
};

describe("practice plan", () => {
  it("fades help after success and strengthens it after failure", () => {
    expect(fadeAssistance("sentence_starter")).toBe("keyword");
    expect(strengthenAssistance("keyword")).toBe("sentence_starter");
  });

  it("uses transfer with no answer reveal for decayed known items", () => {
    expect(
      buildPracticePlan({ ...item, status: "known", seenCount: 8 }),
    ).toMatchObject({
      retrievalStage: "transfer",
      assistance: "none",
      reason: "known_decay",
      contextStrategy: "contrast",
    });
  });

  it("raises support after a failed assisted attempt", () => {
    expect(
      buildPracticePlan(item, {
        modality: "writing",
        assistance: "keyword",
        elicitation: "review_task",
        outcome: "error",
      }).assistance,
    ).toBe("sentence_starter");
  });

  it("removes the final cue after an unaided success", () => {
    expect(
      buildPracticePlan(item, {
        modality: "writing",
        assistance: "intent",
        elicitation: "review_task",
        outcome: "correct",
      }).assistance,
    ).toBe("none");
  });
});
