import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const state = {
    config: {
      providerType: "openai",
      providers: { openai: { model: "gpt-test" } },
      targetLanguage: "English",
      nativeLanguage: "Chinese",
      level: "B1",
    },
    conversation: { id: "conversation-1", agentModifiersJson: null },
    modelOverride: null as { providerType: string; model: string } | null,
    turns: [
      {
        id: "turn-1",
        userInput: "Hello",
        reply: "What was the hardest part?",
      },
    ],
    profileMd: "## Learning goals\n- Speak naturally",
    due: [{ key: "grammar:past", label: "past tense" }],
    weak: [{ key: "grammar:articles", label: "articles" }],
    cached: null as string | null,
  };
  return {
    state,
    getProvider: vi.fn(async () => ({ id: "provider" })),
    getAppState: vi.fn(async () => state.cached),
    setAppState: vi.fn(async (_key: string, value: string) => {
      state.cached = value;
    }),
    getTurnsAfterId: vi.fn(async () => state.turns),
    readProfile: vi.fn(async () => state.profileMd),
    getReviewDueList: vi.fn(async () => state.due),
    getWeakList: vi.fn(async () => state.weak),
    generateInputHints: vi.fn(async () => [
      "回应问题 → The hardest part was ___.",
    ]),
    emitAppEvent: vi.fn(),
    loadConversationForCurrentLanguage: vi.fn(async () => ({
      conversation: state.conversation,
      config: state.config,
    })),
  };
});

vi.mock("../agents/conversation-topics", () => ({
  generateConversationTopics: vi.fn(),
}));
vi.mock("../agents/input-hints", () => ({
  cleanInputHintForDisplay: (value: string) => value.trim(),
  generateInputHints: mocks.generateInputHints,
}));
vi.mock("../agents/quickfire-topics", () => ({
  generateQuickfireTopics: vi.fn(),
}));
vi.mock("../config", () => ({
  getProvider: mocks.getProvider,
  loadConfig: () => mocks.state.config,
}));
vi.mock("../db/app-state", () => ({
  getAppState: mocks.getAppState,
  setAppState: mocks.setAppState,
}));
vi.mock("../db/conversations", () => ({
  getConversationModelOverride: () => mocks.state.modelOverride,
}));
vi.mock("../db/mastery", () => ({
  getReviewDueList: mocks.getReviewDueList,
  getWeakList: mocks.getWeakList,
}));
vi.mock("../db/turns", () => ({
  formatTurns: (turns: Array<{ userInput: string; reply: string }>) =>
    turns
      .map((turn) => `User: ${turn.userInput}\nPartner: ${turn.reply}`)
      .join("\n\n"),
  getTurnsAfterId: mocks.getTurnsAfterId,
}));
vi.mock("../i18n", () => ({ staticT: () => "Context changed" }));
vi.mock("../lib/app-events", () => ({ emitAppEvent: mocks.emitAppEvent }));
vi.mock("../profile/profile", () => ({
  profileSliceForConversation: (md: string) => md,
  readProfile: mocks.readProfile,
}));
vi.mock("../profile/sanity", () => ({ extractSectionBlock: vi.fn() }));
vi.mock("./shared", () => {
  class MissingApiKeyError extends Error {}
  const fingerprint = (value: unknown, prefix: string) =>
    `${prefix}:${JSON.stringify(value)}`;
  return {
    INPUT_HINTS_CACHE_PREFIX: "inputHints:",
    INPUT_HINTS_CACHE_VERSION: 2,
    inputHintContextFingerprint: (value: unknown) =>
      fingerprint(value, "source"),
    inputHintGenerationContextFingerprint: (value: unknown) =>
      fingerprint(value, "generation"),
    loadConversationForCurrentLanguage:
      mocks.loadConversationForCurrentLanguage,
    MissingApiKeyError,
    tailTurnsByChars: <T>(turns: T[]) => turns,
  };
});

import { generateInputHintsForConversation } from "./topics-and-hints";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function sourceFingerprint(): string {
  const latest = mocks.state.turns[mocks.state.turns.length - 1];
  return `source:${JSON.stringify({
    throughTurnId: latest?.id ?? null,
    latestReply: latest?.reply ?? "",
    targetLanguage: mocks.state.config.targetLanguage,
    nativeLanguage: mocks.state.config.nativeLanguage,
    level: mocks.state.config.level,
  })}`;
}

beforeEach(() => {
  mocks.state.config.providerType = "openai";
  mocks.state.config.providers.openai.model = "gpt-test";
  mocks.state.config.targetLanguage = "English";
  mocks.state.config.nativeLanguage = "Chinese";
  mocks.state.config.level = "B1";
  mocks.state.modelOverride = null;
  mocks.state.turns = [
    {
      id: "turn-1",
      userInput: "Hello",
      reply: "What was the hardest part?",
    },
  ];
  mocks.state.profileMd = "## Learning goals\n- Speak naturally";
  mocks.state.due = [{ key: "grammar:past", label: "past tense" }];
  mocks.state.weak = [{ key: "grammar:articles", label: "articles" }];
  mocks.state.cached = null;
  mocks.getProvider.mockClear();
  mocks.getAppState.mockClear();
  mocks.setAppState.mockClear();
  mocks.getTurnsAfterId.mockClear();
  mocks.readProfile.mockClear();
  mocks.getReviewDueList.mockClear();
  mocks.getWeakList.mockClear();
  mocks.generateInputHints.mockReset();
  mocks.generateInputHints.mockResolvedValue([
    "回应问题 → The hardest part was ___.",
  ]);
  mocks.emitAppEvent.mockClear();
  mocks.loadConversationForCurrentLanguage.mockClear();
});

describe("standalone input-hint generation context", () => {
  it("keeps an exact source-cache hit on the lightweight read path", async () => {
    mocks.state.cached = JSON.stringify({
      version: 2,
      generationId: "inline-1",
      throughTurnId: "turn-1",
      contextFingerprint: sourceFingerprint(),
      hints: ["回应问题 → The hardest part was ___."],
    });

    await expect(
      generateInputHintsForConversation("conversation-1", {
        reuseCached: true,
      }),
    ).resolves.toEqual(["回应问题 → The hardest part was ___."]);
    expect(mocks.readProfile).not.toHaveBeenCalled();
    expect(mocks.getReviewDueList).not.toHaveBeenCalled();
    expect(mocks.getWeakList).not.toHaveBeenCalled();
    expect(mocks.getProvider).not.toHaveBeenCalled();
    expect(mocks.generateInputHints).not.toHaveBeenCalled();
  });

  it("revalidates the lightweight source after an awaited cache hit", async () => {
    const cacheRead = deferred<string | null>();
    mocks.state.cached = JSON.stringify({
      version: 2,
      generationId: "inline-old",
      throughTurnId: "turn-1",
      contextFingerprint: sourceFingerprint(),
      hints: ["旧提示 → An old-level hint."],
    });
    mocks.getAppState.mockReturnValueOnce(cacheRead.promise);

    const result = generateInputHintsForConversation("conversation-1", {
      reuseCached: true,
      throwOnError: true,
    });
    await vi.waitFor(() => {
      expect(mocks.getAppState).toHaveBeenCalledTimes(1);
    });
    mocks.state.config.level = "B2";
    cacheRead.resolve(mocks.state.cached);

    await expect(result).resolves.toEqual([
      "回应问题 → The hardest part was ___.",
    ]);
    expect(mocks.generateInputHints).toHaveBeenCalledTimes(1);
    expect(mocks.readProfile).toHaveBeenCalled();
    const written = JSON.parse(
      String(mocks.setAppState.mock.calls[0]?.[1]),
    ) as { contextFingerprint: string };
    expect(written.contextFingerprint).toBe(sourceFingerprint());
  });

  it("coalesces callers only when their full generation context matches", async () => {
    const pending = deferred<string[]>();
    mocks.generateInputHints.mockReturnValueOnce(pending.promise);

    const first = generateInputHintsForConversation("conversation-1", {
      throwOnError: true,
    });
    const second = generateInputHintsForConversation("conversation-1", {
      throwOnError: true,
    });
    await vi.waitFor(() => {
      expect(mocks.generateInputHints).toHaveBeenCalledTimes(1);
    });
    pending.resolve(["回应问题 → The hardest part was ___."]);

    await expect(Promise.all([first, second])).resolves.toEqual([
      ["回应问题 → The hardest part was ___."],
      ["回应问题 → The hardest part was ___."],
    ]);
    expect(mocks.setAppState).toHaveBeenCalledTimes(1);
    expect(mocks.emitAppEvent).toHaveBeenCalledTimes(1);
  });

  it("rejects a stale result when profile context changes during generation", async () => {
    const pending = deferred<string[]>();
    mocks.generateInputHints.mockReturnValueOnce(pending.promise);
    const result = generateInputHintsForConversation("conversation-1", {
      throwOnError: true,
    });
    await vi.waitFor(() => {
      expect(mocks.generateInputHints).toHaveBeenCalledTimes(1);
    });

    mocks.state.profileMd = "## Learning goals\n- Use concise replies";
    pending.resolve(["回应问题 → The hardest part was ___."]);

    await expect(result).rejects.toThrow("Context changed");
    expect(mocks.setAppState).not.toHaveBeenCalled();
    expect(mocks.emitAppEvent).not.toHaveBeenCalled();
  });

  it("starts a separate flight after the effective model selection changes", async () => {
    const firstPending = deferred<string[]>();
    const secondPending = deferred<string[]>();
    mocks.generateInputHints
      .mockReturnValueOnce(firstPending.promise)
      .mockReturnValueOnce(secondPending.promise);

    const first = generateInputHintsForConversation("conversation-1", {
      throwOnError: true,
    });
    await vi.waitFor(() => {
      expect(mocks.generateInputHints).toHaveBeenCalledTimes(1);
    });
    mocks.state.modelOverride = {
      providerType: "openai",
      model: "gpt-other",
    };
    const second = generateInputHintsForConversation("conversation-1", {
      throwOnError: true,
    });
    await vi.waitFor(() => {
      expect(mocks.generateInputHints).toHaveBeenCalledTimes(2);
    });

    secondPending.resolve(["换个角度 → Another current hint."]);
    await expect(second).resolves.toEqual(["换个角度 → Another current hint."]);
    firstPending.resolve(["旧思路 → An obsolete hint."]);
    await expect(first).rejects.toThrow("Context changed");
    expect(mocks.setAppState).toHaveBeenCalledTimes(1);
    expect(mocks.emitAppEvent).toHaveBeenCalledTimes(1);
  });
});
