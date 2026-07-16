import { describe, expect, it } from "vitest";
import {
  compactPersonaSelection,
  completePersonaMention,
  insertPersonaMention,
  mentionSuggestions,
  personaExchangesToChatTurns,
  personaPickerSections,
  toggleGroupPersonaSelection,
} from "./persona-chat-ui";

describe("persona chat UI helpers", () => {
  it("keeps primary and secondary replies as separately named messages", () => {
    const turns = personaExchangesToChatTurns([
      {
        id: "t1",
        createdAt: 1,
        userText: "What do you think?",
        personaMessages: [
          {
            id: "m1",
            personaAgentId: "maya",
            text: "Primary",
            createdAt: 1,
            sortOrder: 11,
          },
          {
            id: "m2",
            personaAgentId: "alex",
            text: "Secondary",
            createdAt: 1,
            sortOrder: 12,
          },
        ],
        analysis: null,
        analysisProse: null,
        analysisDiagnostic: null,
        excludeFromContext: false,
      },
    ]);

    expect(turns[0].partnerText).toBe("Primary");
    expect(turns[0].personaMessages).toEqual([
      { id: "m1", personaAgentId: "maya", text: "Primary" },
      { id: "m2", personaAgentId: "alex", text: "Secondary" },
    ]);
  });

  it("enforces a four-person group selection cap", () => {
    expect(toggleGroupPersonaSelection(["a", "b", "c", "d"], "e")).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(toggleGroupPersonaSelection(["a", "b"], "b")).toEqual(["a"]);
  });

  it("builds a compact single or group persona label", () => {
    const maya = { id: "maya", name: "Maya", icon: "🌿" };
    const alex = { id: "alex", name: "Alex", icon: "🧭" };

    expect(compactPersonaSelection([maya], "")).toEqual({
      icons: ["🌿"],
      label: "Maya",
      group: false,
    });
    expect(compactPersonaSelection([maya, alex], "Weekend English")).toEqual({
      icons: ["🌿", "🧭"],
      label: "Weekend English",
      group: true,
    });
    expect(compactPersonaSelection([maya, alex], "  ")).toEqual({
      icons: ["🌿", "🧭"],
      label: "Maya, Alex",
      group: true,
    });
  });

  it("keeps recent personas out of the remaining picker section", () => {
    const personas = [
      { id: "maya", name: "Maya", icon: "🌿", lastUsedAt: 10 },
      { id: "alex", name: "Alex", icon: "🧭", lastUsedAt: 30 },
      { id: "lina", name: "Lina", icon: "🎧", lastUsedAt: null },
    ];

    const sections = personaPickerSections(personas, 2);
    expect(sections.recent.map((persona) => persona.id)).toEqual([
      "alex",
      "maya",
    ]);
    expect(sections.remaining.map((persona) => persona.id)).toEqual(["lina"]);
  });

  it("inserts an @ mention at the cursor with useful spacing", () => {
    expect(insertPersonaMention("Could you explain?", "Maya", 6)).toEqual({
      value: "Could @Maya you explain?",
      cursor: 12,
    });
  });

  it("suggests active members for the @ token and completes it", () => {
    const members = [
      { id: "maya", name: "Maya", muted: 0, leftAt: null },
      { id: "alex", name: "Alex", muted: 1, leftAt: null },
      { id: "mina", name: "Mina", muted: 0, leftAt: 2 },
    ];
    expect(mentionSuggestions("hello @m", 8, members)).toEqual([members[0]]);
    expect(completePersonaMention("hello @m", "Maya", 8)).toEqual({
      value: "hello @Maya ",
      cursor: 12,
    });
  });
});
