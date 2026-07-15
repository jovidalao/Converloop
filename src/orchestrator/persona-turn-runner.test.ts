import { describe, expect, it, vi } from "vitest";
import {
  fixRegenerationRoute,
  resolvePersonaTurnInput,
  runPersonaReplyPlan,
} from "./persona-turn-runner";

describe("resolvePersonaTurnInput", () => {
  it("routes a hidden opening without grading or persisting it as learner text", () => {
    expect(
      resolvePersonaTurnInput("", {
        openingInstruction: "Open a conversation about travel.",
      }),
    ).toEqual({
      routeInput: "Open a conversation about travel.",
      learnerInput: "",
      openingInstruction: "Open a conversation about travel.",
      shouldGrade: false,
    });
  });

  it("keeps prompt macros ungraded and ordinary replies gradable", () => {
    expect(
      resolvePersonaTurnInput("Ask a surprising question", {
        displayText: "/surprise",
      }),
    ).toMatchObject({
      shouldGrade: false,
      learnerInput: "Ask a surprising question",
    });
    expect(resolvePersonaTurnInput("@Maya I agree", {})).toMatchObject({
      routeInput: "@Maya I agree",
      learnerInput: "@Maya I agree",
      shouldGrade: true,
    });
    expect(
      resolvePersonaTurnInput("A side question", { offRecord: true }),
    ).toMatchObject({ shouldGrade: false });
  });
});

describe("fixRegenerationRoute", () => {
  it("keeps the original primary and reuses a newly routed speaker as secondary", () => {
    expect(
      fixRegenerationRoute({ primaryId: "alex", secondaryId: "lina" }, "maya"),
    ).toEqual({ primaryId: "maya", secondaryId: "alex" });
    expect(
      fixRegenerationRoute({ primaryId: "maya", secondaryId: "alex" }, "maya"),
    ).toEqual({ primaryId: "maya", secondaryId: "alex" });
  });
});

describe("runPersonaReplyPlan", () => {
  it("persists the primary before asking the optional secondary to reply", async () => {
    const events: string[] = [];
    const result = await runPersonaReplyPlan(
      { primaryId: "maya", secondaryId: "alex" },
      {
        reply: async (personaId) => {
          events.push(`reply:${personaId}`);
          return personaId === "maya" ? "Primary" : "Secondary";
        },
        persistPrimary: async (reply) => {
          events.push(`persist-primary:${reply}`);
        },
        persistSecondary: async (personaId, reply) => {
          events.push(`persist-secondary:${personaId}:${reply}`);
        },
      },
    );

    expect(events).toEqual([
      "reply:maya",
      "persist-primary:Primary",
      "reply:alex",
      "persist-secondary:alex:Secondary",
    ]);
    expect(result).toEqual({
      primaryReply: "Primary",
      secondaryReply: "Secondary",
    });
  });

  it("keeps the persisted primary reply when a secondary reply fails", async () => {
    const persistSecondary = vi.fn();
    const onSecondaryError = vi.fn();
    const result = await runPersonaReplyPlan(
      { primaryId: "maya", secondaryId: "alex" },
      {
        reply: async (personaId) => {
          if (personaId === "alex") throw new Error("secondary failed");
          return "Primary";
        },
        persistPrimary: vi.fn(async () => {}),
        persistSecondary,
        onSecondaryError,
      },
    );

    expect(result).toEqual({
      primaryReply: "Primary",
      secondaryReply: null,
    });
    expect(persistSecondary).not.toHaveBeenCalled();
    expect(onSecondaryError).toHaveBeenCalledOnce();
  });
});
