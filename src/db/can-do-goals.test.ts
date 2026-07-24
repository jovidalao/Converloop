import { describe, expect, it } from "vitest";
import { canDoEvidence } from "./can-do-goals";
import type { CanDoGoal } from "./schema";

function goal(evidenceJson: string): CanDoGoal {
  return {
    id: "g1",
    projectId: "p1",
    title: "Can explain a project",
    description: "Explain one project and answer a follow-up.",
    baselineTask: "Explain the current project.",
    transferTask: "Explain a different project to a non-technical listener.",
    status: "active",
    evidenceJson,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe("can-do evidence", () => {
  it("keeps only valid baseline and transfer evidence", () => {
    expect(
      canDoEvidence(
        goal(
          JSON.stringify([
            { stage: "baseline", note: "first try", createdAt: 1 },
            { stage: "transfer", note: "new context", createdAt: 2 },
            { stage: "invalid", note: "ignored", createdAt: 3 },
          ]),
        ),
      ),
    ).toHaveLength(2);
  });

  it("treats corrupt stored JSON as no evidence", () => {
    expect(canDoEvidence(goal("{broken"))).toEqual([]);
  });
});
