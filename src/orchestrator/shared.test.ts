import { describe, expect, it } from "vitest";
import {
  conversationUsesTargetLanguage,
  tailTurnsByCountAndChars,
} from "./shared";

describe("conversation target-language guard", () => {
  it("matches normalized display names and fails closed for another or missing scope", () => {
    expect(conversationUsesTargetLanguage("en", "English")).toBe(true);
    expect(conversationUsesTargetLanguage("es", "Spanish")).toBe(true);
    expect(conversationUsesTargetLanguage("en", "Spanish")).toBe(false);
    expect(conversationUsesTargetLanguage("", "English")).toBe(false);
  });
});

describe("tailTurnsByCountAndChars", () => {
  it("keeps the newest turns while enforcing count and character budgets", () => {
    const turns = [
      { userInput: "old", reply: "old reply" },
      { userInput: "middle ".repeat(80), reply: "middle reply" },
      { userInput: "recent one", reply: "recent reply" },
      { userInput: "latest", reply: "latest reply" },
    ];

    const picked = tailTurnsByCountAndChars(turns, 3, 120);

    expect(picked).toEqual([
      { userInput: "recent one", reply: "recent reply" },
      { userInput: "latest", reply: "latest reply" },
    ]);
  });
});
