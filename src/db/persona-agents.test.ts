import { describe, expect, it } from "vitest";
import {
  BUILTIN_PERSONA_IDS,
  canDeletePersona,
  canDisablePersona,
  normalizePersonaDraft,
} from "./persona-agents";

describe("persona agents", () => {
  it("defines stable built-in ids", () => {
    expect(BUILTIN_PERSONA_IDS).toEqual(["maya", "alex", "lina"]);
  });

  it("normalizes editable fields and speech rate", () => {
    expect(
      normalizePersonaDraft({
        name: " Maya ",
        icon: " 🌿 ",
        description: " warm ",
        prompt: " chat ",
        accent: "American English",
        register: "casual",
        conversationPace: "balanced",
        edgeVoice: "",
        mimoVoice: "Chloe",
        speechRate: 400,
      }),
    ).toMatchObject({
      name: "Maya",
      icon: "🌿",
      description: "warm",
      prompt: "chat",
      edgeVoice: null,
      mimoVoice: "Chloe",
      speechRate: 100,
    });
  });

  it("rejects disabling or deleting the default persona", () => {
    expect(canDisablePersona({ id: "maya" }, "maya")).toBe(false);
    expect(canDeletePersona({ id: "custom", builtIn: 0 }, "custom")).toBe(
      false,
    );
  });

  it("allows disabling a non-default and deleting a non-default custom persona", () => {
    expect(canDisablePersona({ id: "alex" }, "maya")).toBe(true);
    expect(canDeletePersona({ id: "custom", builtIn: 0 }, "maya")).toBe(true);
    expect(canDeletePersona({ id: "alex", builtIn: 1 }, "maya")).toBe(false);
  });

  it("rejects missing required persona fields", () => {
    expect(() =>
      normalizePersonaDraft({
        name: "",
        icon: "🌿",
        description: "warm",
        prompt: "chat",
        accent: "",
        register: "casual",
        conversationPace: "balanced",
        edgeVoice: null,
        mimoVoice: null,
        speechRate: 0,
      }),
    ).toThrow("Persona name is required");
  });
});
