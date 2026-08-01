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
        userInput: "I had a presentation too.",
        reply: "What was the hardest part of yours?",
      },
    ],
    profileMd: "## Learning goals\n- Speak naturally",
    due: [{ key: "grammar:past", label: "past tense" }],
    weak: [{ key: "grammar:articles", label: "articles" }],
    compactHint: "直接回答 → The hardest part was ___.",
    cached: null as string | null,
  };

  return {
    state,
    generateReplyIdeas: vi.fn(),
    getProvider: vi.fn(async () => ({ id: "provider" })),
    getAppState: vi.fn(async () => state.cached),
    setAppState: vi.fn(async (_key: string, value: string) => {
      state.cached = value;
    }),
    getTurnsAfterId: vi.fn(async () => state.turns),
    readProfile: vi.fn(async () => state.profileMd),
    getReviewDueList: vi.fn(async () => state.due),
    getWeakList: vi.fn(async () => state.weak),
    loadCachedInputHints: vi.fn(async () => [state.compactHint]),
    loadConversationForCurrentLanguage: vi.fn(async () => ({
      conversation: state.conversation,
      config: state.config,
    })),
  };
});

vi.mock("../agents/reply-ideas", async () => {
  const actual = await vi.importActual<typeof import("../agents/reply-ideas")>(
    "../agents/reply-ideas",
  );
  return { ...actual, generateReplyIdeas: mocks.generateReplyIdeas };
});
vi.mock("../config", () => ({ getProvider: mocks.getProvider }));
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
  getTurnsAfterId: mocks.getTurnsAfterId,
  visibleTurnInput: (turn: { userInput: string }) => turn.userInput,
}));
vi.mock("../i18n", () => ({ staticT: () => "Context changed" }));
vi.mock("../profile/profile", () => ({
  profileSliceForConversation: (md: string) => md,
  readProfile: mocks.readProfile,
}));
vi.mock("./shared", () => {
  class MissingApiKeyError extends Error {}
  return {
    inputHintContextFingerprint: (value: unknown) =>
      `source:${JSON.stringify(value)}`,
    loadConversationForCurrentLanguage:
      mocks.loadConversationForCurrentLanguage,
    MissingApiKeyError,
    tailTurnsByCountAndChars: <T>(turns: T[], maxTurns: number) =>
      turns.slice(-maxTurns),
  };
});
vi.mock("./topics-and-hints", () => ({
  loadCachedInputHints: mocks.loadCachedInputHints,
}));

import type { ReplyIdeasGuide } from "../agents/reply-ideas";
import { getReplyIdeasForConversation } from "./reply-ideas";

const oldGuide: ReplyIdeasGuide = {
  situationSummary: "先直接回答，再自然延续这个话题。",
  directions: [
    {
      title: "直接回答",
      guidance: "先说出最难的部分，再把问题交还给对方。",
      example: "The hardest part was ___. What about yours?",
      phrases: [
        { expression: "The hardest part was ___", usage: "直接说明难点。" },
        { expression: "What about yours?", usage: "邀请对方分享。" },
      ],
    },
    {
      title: "请教方法",
      guidance: "回答之后，请对方分享应对方式。",
      example: "I struggled with ___. How did you handle it?",
      phrases: [
        { expression: "I struggled with ___", usage: "说明遇到的困难。" },
        { expression: "How did you handle it?", usage: "询问处理方式。" },
      ],
    },
    {
      title: "比较经历",
      guidance: "简短回答，再邀请对方比较彼此的体验。",
      example: "For me, ___ was difficult. Was yours similar?",
      phrases: [
        { expression: "For me, ___ was difficult", usage: "说明自己的情况。" },
        { expression: "Was yours similar?", usage: "邀请比较经历。" },
      ],
    },
  ],
};

const currentGuide: ReplyIdeasGuide = {
  ...oldGuide,
  situationSummary: "先用简洁的方式回答，再选择一个方向展开。",
  directions: oldGuide.directions.map((direction, index) => ({
    ...direction,
    title: `${direction.title}（新 ${index + 1}）`,
  })),
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mocks.state.config.providerType = "openai";
  mocks.state.config.providers.openai.model = "gpt-test";
  mocks.state.config.targetLanguage = "English";
  mocks.state.config.nativeLanguage = "Chinese";
  mocks.state.config.level = "B1";
  mocks.state.conversation = {
    id: "conversation-1",
    agentModifiersJson: null,
  };
  mocks.state.modelOverride = null;
  mocks.state.turns = [
    {
      id: "turn-1",
      userInput: "I had a presentation too.",
      reply: "What was the hardest part of yours?",
    },
  ];
  mocks.state.profileMd = "## Learning goals\n- Speak naturally";
  mocks.state.due = [{ key: "grammar:past", label: "past tense" }];
  mocks.state.weak = [{ key: "grammar:articles", label: "articles" }];
  mocks.state.compactHint = "直接回答 → The hardest part was ___.";
  mocks.state.cached = null;

  mocks.generateReplyIdeas.mockReset();
  mocks.generateReplyIdeas.mockResolvedValue(oldGuide);
  mocks.getProvider.mockClear();
  mocks.getAppState.mockReset();
  mocks.getAppState.mockImplementation(async () => mocks.state.cached);
  mocks.setAppState.mockClear();
  mocks.getTurnsAfterId.mockClear();
  mocks.readProfile.mockClear();
  mocks.getReviewDueList.mockClear();
  mocks.getWeakList.mockClear();
  mocks.loadCachedInputHints.mockClear();
  mocks.loadConversationForCurrentLanguage.mockClear();
});

describe("reply-ideas generation context", () => {
  it("does not return an old cache hit when context changes during the cache read", async () => {
    await expect(
      getReplyIdeasForConversation("conversation-1", mocks.state.compactHint, {
        reuseCached: false,
      }),
    ).resolves.toEqual(oldGuide);
    const oldEnvelope = mocks.state.cached;
    expect(oldEnvelope).not.toBeNull();

    const cacheRead = deferred<string | null>();
    mocks.getAppState.mockReturnValueOnce(cacheRead.promise);
    mocks.generateReplyIdeas.mockResolvedValueOnce(currentGuide);

    const result = getReplyIdeasForConversation(
      "conversation-1",
      mocks.state.compactHint,
    );
    await vi.waitFor(() => {
      expect(mocks.getAppState).toHaveBeenCalledTimes(1);
    });
    mocks.state.profileMd = "## Learning goals\n- Keep replies concise";
    cacheRead.resolve(oldEnvelope);

    await expect(result).resolves.toEqual(currentGuide);
    expect(mocks.generateReplyIdeas).toHaveBeenCalledTimes(2);
    expect(mocks.setAppState).toHaveBeenCalledTimes(2);
  });

  it("coalesces callers whose complete generation context matches", async () => {
    const pending = deferred<ReplyIdeasGuide>();
    mocks.generateReplyIdeas.mockReturnValueOnce(pending.promise);

    const first = getReplyIdeasForConversation(
      "conversation-1",
      mocks.state.compactHint,
      { reuseCached: false },
    );
    const second = getReplyIdeasForConversation(
      "conversation-1",
      mocks.state.compactHint,
      { reuseCached: false },
    );
    await vi.waitFor(() => {
      expect(mocks.generateReplyIdeas).toHaveBeenCalledTimes(1);
    });
    pending.resolve(oldGuide);

    await expect(Promise.all([first, second])).resolves.toEqual([
      oldGuide,
      oldGuide,
    ]);
    expect(mocks.setAppState).toHaveBeenCalledTimes(1);
  });

  it("rejects a generated guide when its complete context changes before commit", async () => {
    const pending = deferred<ReplyIdeasGuide>();
    mocks.generateReplyIdeas.mockReturnValueOnce(pending.promise);

    const result = getReplyIdeasForConversation(
      "conversation-1",
      mocks.state.compactHint,
      { reuseCached: false },
    );
    await vi.waitFor(() => {
      expect(mocks.generateReplyIdeas).toHaveBeenCalledTimes(1);
    });
    mocks.state.profileMd = "## Learning goals\n- Use concise replies";
    pending.resolve(oldGuide);

    await expect(result).rejects.toThrow("Context changed");
    expect(mocks.setAppState).not.toHaveBeenCalled();
  });
});
