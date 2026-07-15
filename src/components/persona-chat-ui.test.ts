import { describe, expect, it } from "vitest";
import {
  insertPersonaMention,
  personaExchangesToChatTurns,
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

  it("inserts an @ mention at the cursor with useful spacing", () => {
    expect(insertPersonaMention("Could you explain?", "Maya", 6)).toEqual({
      value: "Could @Maya you explain?",
      cursor: 12,
    });
  });
});
