import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MaintainerLearningSnapshot } from "../profile/learning-snapshot";
import type { GenerateOptions, ModelProvider } from "../providers/types";
import { runMaintainer } from "./maintainer";

const { writeProfileMock } = vi.hoisted(() => ({
  writeProfileMock: vi.fn(async () => {}),
}));

vi.mock("../profile/profile", () => ({
  writeProfile: writeProfileMock,
}));

const CANARY_A = "CANARY_A_PRIVATE_HOBART_EMPLOYER";
const CANARY_B = "CANARY_B_DIFFERENT_CONVERSATION_SECRET";

const currentProfile = `# Learner Profile · Chinese → English · B1

## Learning goals
- Speak more confidently.

## Practice preferences
### Conversation
- Keep replies concise.

## Working on
- ${CANARY_A}

## Comfortable with
- Old personal detail

## Avoids / rarely attempts
-

## Recently introduced
-

## Expression gaps
-
`;

const snapshot: MaintainerLearningSnapshot = {
  weak: [
    {
      key: "grammar:article_usage",
      type: "grammar",
      errorCount: 4,
      seenCount: 7,
      status: "struggling",
      lastSeenAt: Date.now(),
    },
    {
      key: "gap:decline_request_politely",
      type: "expression_gap",
      errorCount: 2,
      seenCount: 2,
      status: "learning",
      lastSeenAt: Date.now(),
    },
  ],
  recentlyKnown: [{ key: "vocab:receipt", type: "vocab" }],
  recentlyIntroduced: [
    { key: "collocation:look_forward_to", type: "collocation" },
  ],
};

const validSelection = `## Working on
- [weak_1]

## Comfortable with
- [known_1]

## Avoids / rarely attempts

## Recently introduced
- [introduced_1]

## Expression gaps
- [gap_1]`;

function providerReturning(
  output: string,
  capture?: (options: GenerateOptions) => void,
): ModelProvider {
  return {
    async generate(options) {
      capture?.(options);
      return output;
    },
    async stream() {
      return output;
    },
  };
}

function input(currentMd = currentProfile, data = snapshot) {
  return {
    nativeLanguage: "Chinese",
    targetLanguage: "English",
    level: "B1",
    currentMd,
    data,
  };
}

beforeEach(() => {
  writeProfileMock.mockClear();
});

describe("learning-only profile maintainer", () => {
  it("never sends the current profile or conversation canaries to the provider", async () => {
    let prompt = "";
    const result = await runMaintainer(
      providerReturning(validSelection, (options) => {
        prompt = options.messages.map((message) => message.content).join("\n");
      }),
      input(),
    );

    expect(result.written).toBe(true);
    expect(prompt).not.toContain(CANARY_A);
    expect(prompt).not.toContain("Speak more confidently");
    expect(prompt).not.toContain("Keep replies concise");
    expect(prompt).not.toContain("article_usage");
    expect(prompt).not.toContain("receipt");
    expect(prompt).toContain('"id":"weak_1"');
  });

  it("produces the same provider request for A/B profiles with different private text", async () => {
    const prompts: string[] = [];
    const provider = providerReturning(validSelection, (options) => {
      prompts.push(JSON.stringify(options.messages));
    });

    await runMaintainer(provider, input());
    await runMaintainer(
      provider,
      input(currentProfile.replace(new RegExp(CANARY_A, "g"), CANARY_B)),
    );

    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toBe(prompts[1]);
    expect(prompts[0]).not.toContain(CANARY_A);
    expect(prompts[1]).not.toContain(CANARY_B);
  });

  it("hydrates only validated ledger references and clears polluted managed sections", async () => {
    const result = await runMaintainer(
      providerReturning(validSelection),
      input(),
    );

    expect(result.written).toBe(true);
    expect(result.profile).toContain(
      "## Learning goals\n- Speak more confidently.",
    );
    expect(result.profile).toContain(
      "## Practice preferences\n### Conversation\n- Keep replies concise.",
    );
    expect(result.profile).toContain("## Working on\n- article usage");
    expect(result.profile).toContain("## Comfortable with\n- receipt");
    expect(result.profile).toContain(
      "## Recently introduced\n- look forward to",
    );
    expect(result.profile).toContain(
      "## Expression gaps\n- decline request politely",
    );
    expect(result.profile).not.toContain(CANARY_A);
    expect(result.profile).not.toContain("Old personal detail");
    expect(writeProfileMock).toHaveBeenCalledOnce();
  });

  it("fails closed when prose is injected inside a legal section", async () => {
    const malicious = validSelection.replace(
      "- [weak_1]",
      `- [weak_1]\n- ${CANARY_B}`,
    );
    const result = await runMaintainer(providerReturning(malicious), input());

    expect(result.written).toBe(false);
    expect(result.reason).toContain("non-reference");
    expect(writeProfileMock).not.toHaveBeenCalled();
  });

  it("omits malformed ledger keys and rejects attempts to reference them", async () => {
    const poisoned: MaintainerLearningSnapshot = {
      weak: [
        ...snapshot.weak,
        {
          key: `grammar:article_usage\n${CANARY_B}`,
          type: "grammar",
          errorCount: 9,
          seenCount: 9,
          status: "struggling",
          lastSeenAt: Date.now(),
        },
      ],
      recentlyKnown: snapshot.recentlyKnown,
      recentlyIntroduced: snapshot.recentlyIntroduced,
    };
    let prompt = "";
    const attemptedReference = validSelection.replace(
      "- [weak_1]",
      "- [weak_1]\n- [weak_2]",
    );
    const result = await runMaintainer(
      providerReturning(attemptedReference, (options) => {
        prompt = JSON.stringify(options.messages);
      }),
      input(currentProfile, poisoned),
    );

    expect(prompt).not.toContain(CANARY_B);
    expect(result.written).toBe(false);
    expect(result.reason).toContain("ineligible");
    expect(writeProfileMock).not.toHaveBeenCalled();
  });
});
