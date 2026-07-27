import { describe, expect, it } from "vitest";
import type { TutorAnalysis } from "../agents/schema";
import type { ConversationMeta } from "../db/conversations";
import type { ChatTurn } from "../db/turns";
import {
  buildConversationItems,
  buildListeningQueueItems,
  type ListeningItem,
  reconcileListeningQueueIndex,
} from "./listening";
import { playbackSentenceKey } from "./playback-sentence-filter";

// Minimal target-language analysis (no expression gap). `natural` defaults to `corrected`.
function analysis(
  corrected: string,
  natural: string = corrected,
): TutorAnalysis {
  return {
    is_correct: true,
    corrected,
    natural,
    issues: [],
    mastery_updates: [],
    expression_gap: null,
  };
}

function gapAnalysis(target: string): TutorAnalysis {
  return {
    is_correct: false,
    corrected: "",
    natural: "",
    issues: [],
    mastery_updates: [],
    expression_gap: {
      mastery_key: "gap:x",
      mastery_label: "x",
      original: "我想说……",
      target_expression: target,
      explanation: "",
      key_items: [],
    },
  };
}

function turn(partial: Partial<ChatTurn> & { id: string }): ChatTurn {
  return {
    userText: "",
    partnerText: undefined,
    analysis: null,
    ...partial,
  };
}

const plain = { id: "c1", agentModifiersJson: null } as ConversationMeta;

function sayDrillConv(interaction: string): ConversationMeta {
  return {
    id: "c1",
    agentModifiersJson: JSON.stringify({
      drill: { modeId: "m", params: {}, def: { interaction } },
    }),
  } as ConversationMeta;
}

describe("buildConversationItems", () => {
  it("emits the learner's idiomatic line then the AI reply, in order", () => {
    const items = buildConversationItems(plain, [
      turn({
        id: "t1",
        userText: "I has a cat",
        partnerText: "Nice, what's its name?",
        analysis: analysis("I have a cat"),
      }),
    ]);
    expect(items.map((i) => [i.side, i.text])).toEqual([
      ["user", "I have a cat"],
      ["ai", "Nice, what's its name?"],
    ]);
    expect(items[0].id).toBe("t1:user");
    expect(items[1].id).toBe("t1:ai");
  });

  it("prefers the more-natural rewrite when it differs from the correction", () => {
    const items = buildConversationItems(plain, [
      turn({
        id: "t1",
        userText: "I want eat",
        partnerText: "ok",
        analysis: analysis("I want to eat", "I'm hungry — let's grab a bite"),
      }),
    ]);
    expect(items[0].text).toBe("I'm hungry — let's grab a bite");
  });

  it("uses the idiomatic target sentence for native/mixed (expression-gap) turns", () => {
    const items = buildConversationItems(plain, [
      turn({
        id: "t1",
        userText: "我想婉拒他",
        partnerText: "Got it.",
        analysis: gapAnalysis("I'd rather not, if that's okay."),
      }),
    ]);
    expect(items.map((i) => [i.side, i.text])).toEqual([
      ["user", "I'd rather not, if that's okay."],
      ["ai", "Got it."],
    ]);
  });

  it("keeps an already-correct learner line as listening material", () => {
    const items = buildConversationItems(plain, [
      turn({
        id: "t1",
        userText: "I had a great weekend.",
        partnerText: "Glad to hear it!",
        analysis: analysis("I had a great weekend."),
      }),
    ]);
    expect(items[0]).toMatchObject({
      side: "user",
      text: "I had a great weekend.",
    });
  });

  it("skips the learner line when the turn has no analysis (e.g. AI opening)", () => {
    const items = buildConversationItems(plain, [
      turn({
        id: "t1",
        userText: "",
        partnerText: "Hi there!",
        analysis: null,
      }),
    ]);
    expect(items).toEqual([
      {
        id: "t1:ai",
        conversationId: "c1",
        turnId: "t1",
        side: "ai",
        text: "Hi there!",
      },
    ]);
  });

  it("for say drills, emits only the AI [[SAY]] sentence (not the transcription)", () => {
    const items = buildConversationItems(sayDrillConv("say-hidden"), [
      turn({
        id: "t1",
        userText: "the train leaves at noon",
        partnerText: "Great try!\n[[SAY]]The train leaves at noon.[[/SAY]]",
        analysis: analysis("The train leaves at noon."),
      }),
    ]);
    expect(items).toEqual([
      {
        id: "t1:ai",
        conversationId: "c1",
        turnId: "t1",
        side: "ai",
        text: "The train leaves at noon.",
      },
    ]);
  });

  it("treats chat-interaction drills (quickfire) like normal conversations", () => {
    const items = buildConversationItems(sayDrillConv("chat"), [
      turn({
        id: "t1",
        userText: "I go store",
        partnerText: "Where exactly?",
        analysis: analysis("I'm going to the store"),
      }),
    ]);
    expect(items.map((i) => i.side)).toEqual(["user", "ai"]);
  });
});

describe("buildListeningQueueItems", () => {
  const options = {
    targetLanguage: "English",
    nativeLanguage: "Chinese",
    purpose: "listening" as const,
  };

  it("splits source replies, filters unsuitable lines, and keeps stable source indices", () => {
    const source = buildConversationItems(plain, [
      turn({
        id: "t1",
        partnerText:
          "Correction: I went home. We can meet after lunch. See you tomorrow morning!",
      }),
    ]);
    const queue = buildListeningQueueItems(source, options);
    expect(queue.map((item) => item.text)).toEqual([
      "We can meet after lunch.",
      "See you tomorrow morning!",
    ]);
    expect(queue.map((item) => item.id)).toEqual([
      `t1:ai#sentence:0:${playbackSentenceKey("We can meet after lunch.")}`,
      `t1:ai#sentence:1:${playbackSentenceKey("See you tomorrow morning!")}`,
    ]);
  });

  it("uses the same content exclusion key for every source occurrence", () => {
    const sentence = "Please bring your notes tomorrow.";
    const source = buildConversationItems(plain, [
      turn({ id: "t1", partnerText: sentence }),
      turn({ id: "t2", partnerText: sentence }),
    ]);
    expect(
      buildListeningQueueItems(source, {
        ...options,
        excludedKeys: new Set([playbackSentenceKey(sentence)]),
      }),
    ).toEqual([]);
  });

  it("drops a source-level native prompt when filtering removed part of the source", () => {
    const source: ListeningItem[] = [
      {
        id: "turn:ai",
        conversationId: "conversation",
        turnId: "turn",
        side: "ai",
        text: "Note. We can meet after lunch.",
        nativePrompt: "整段来源翻译",
      },
    ];
    const queue = buildListeningQueueItems(source, options);
    expect(queue).toHaveLength(1);
    expect(queue[0]?.text).toBe("We can meet after lunch.");
    expect(queue[0]?.nativePrompt).toBeUndefined();
    expect(queue[0]?.id).not.toBe(source[0]?.id);
  });
});

describe("reconcileListeningQueueIndex", () => {
  const ids = (...values: string[]) => values.map((id) => ({ id }));

  it("keeps the same active id when a preceding queue row is removed", () => {
    expect(
      reconcileListeningQueueIndex(ids("a", "b", "c"), ids("b", "c"), 1),
    ).toEqual({ index: 0, activeRemoved: false });
  });

  it("selects the nearest valid row and flags when the active row was removed", () => {
    expect(
      reconcileListeningQueueIndex(ids("a", "b", "c"), ids("a", "c"), 1),
    ).toEqual({ index: 1, activeRemoved: true });
    expect(reconcileListeningQueueIndex(ids("a"), [], 0)).toEqual({
      index: 0,
      activeRemoved: true,
    });
  });
});
