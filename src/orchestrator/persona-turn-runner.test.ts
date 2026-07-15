import { describe, expect, it, vi } from "vitest";
import { runPersonaReplyPlan } from "./persona-turn-runner";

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
