import { describe, expect, it } from "vitest";
import { emptyPersonaDraft, personaDraftFromAgent } from "./persona-agent-form";

describe("persona agent form", () => {
  it("starts a custom persona with sensible language-learning defaults", () => {
    expect(emptyPersonaDraft()).toMatchObject({
      icon: "🙂",
      register: "casual",
      conversationPace: "balanced",
      speechRate: 0,
      edgeVoice: null,
      mimoVoice: null,
    });
  });

  it("copies only editable fields from a stored persona", () => {
    const draft = personaDraftFromAgent({
      id: "maya",
      name: "Maya",
      icon: "🌿",
      description: "Warm",
      prompt: "Be warm",
      accent: "American English",
      register: "casual",
      conversationPace: "balanced",
      edgeVoice: "edge",
      mimoVoice: "mimo",
      speechRate: 4,
      enabled: 1,
      builtIn: 1,
      deletedAt: null,
      createdAt: 1,
      updatedAt: 1,
      lastUsedAt: null,
    });

    expect(draft).toEqual({
      name: "Maya",
      icon: "🌿",
      description: "Warm",
      prompt: "Be warm",
      accent: "American English",
      register: "casual",
      conversationPace: "balanced",
      edgeVoice: "edge",
      mimoVoice: "mimo",
      speechRate: 4,
    });
  });
});
