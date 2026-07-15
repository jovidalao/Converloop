import { describe, expect, it } from "vitest";
import type { GenerateOptions, ModelProvider } from "../providers/types";
import {
  routePersonaTurn,
  UnavailablePersonaMentionError,
} from "./group-router";

function provider(
  generate: (opts: GenerateOptions) => string | Promise<string>,
): ModelProvider {
  return {
    generate: async (opts) => generate(opts),
    async stream() {
      throw new Error("not used");
    },
  };
}

const members = [
  {
    id: "maya",
    name: "Maya",
    description: "Warm everyday conversation",
    eligible: true,
    lastSpokeAt: 30,
  },
  {
    id: "alex",
    name: "Alex",
    description: "Curious friendly debate",
    eligible: true,
    lastSpokeAt: 20,
  },
  {
    id: "lina",
    name: "Lina",
    description: "Patient cultural exchange",
    eligible: true,
    lastSpokeAt: null,
  },
];

describe("routePersonaTurn", () => {
  it("routes a single-persona conversation without spending a router call", async () => {
    let calls = 0;
    const result = await routePersonaTurn(
      provider(() => {
        calls += 1;
        return "{}";
      }),
      {
        userInput: "How was your weekend?",
        members: [members[0]],
        recentTranscript: "",
      },
    );

    expect(result).toEqual({
      primaryId: "maya",
      secondaryId: null,
      learnerInput: "How was your weekend?",
      source: "single",
    });
    expect(calls).toBe(0);
  });

  it("routes explicit mentions in written order and strips them for the tutor", async () => {
    let calls = 0;
    const result = await routePersonaTurn(
      provider(() => {
        calls += 1;
        return "{}";
      }),
      {
        userInput: "@Alex, what do you think? @Lina can add a cultural angle.",
        members,
        recentTranscript: "",
      },
    );

    expect(result).toMatchObject({
      primaryId: "alex",
      secondaryId: "lina",
      source: "mention",
    });
    expect(result.learnerInput).toBe(
      "what do you think? can add a cultural angle.",
    );
    expect(calls).toBe(0);
  });

  it("rejects a mention of a muted or exited member", async () => {
    await expect(
      routePersonaTurn(
        provider(() => "{}"),
        {
          userInput: "@Alex please answer this one",
          members: members.map((member) =>
            member.id === "alex" ? { ...member, eligible: false } : member,
          ),
          recentTranscript: "",
        },
      ),
    ).rejects.toBeInstanceOf(UnavailablePersonaMentionError);
  });

  it("uses one compact structured call when nobody is mentioned", async () => {
    const calls: GenerateOptions[] = [];
    const result = await routePersonaTurn(
      provider((opts) => {
        calls.push(opts);
        return JSON.stringify({ primaryId: "alex", secondaryId: "maya" });
      }),
      {
        userInput: "Is remote work actually better for creativity?",
        members,
        recentTranscript: "User: Earlier message\nMaya: Earlier reply",
      },
    );

    expect(result).toMatchObject({
      primaryId: "alex",
      secondaryId: "maya",
      source: "model",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].maxTokens).toBeLessThanOrEqual(300);
    expect(calls[0].meta?.label).toBe("group-router");
    expect(calls[0].jsonSchema).toBeTruthy();
  });

  it("falls back to the least-recently-speaking member on invalid output", async () => {
    const result = await routePersonaTurn(
      provider(() =>
        JSON.stringify({ primaryId: "missing", secondaryId: "maya" }),
      ),
      {
        userInput: "Who wants to answer?",
        members,
        recentTranscript: "x".repeat(10_000),
      },
    );

    expect(result).toEqual({
      primaryId: "lina",
      secondaryId: null,
      learnerInput: "Who wants to answer?",
      source: "fallback",
    });
  });
});
