import { describe, expect, it } from "vitest";
import { tailTurnsByCountAndChars } from "./shared";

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
