import { describe, expect, it } from "vitest";
import { sentenceEntries } from "./sentence-book";

const row = {
  id: "new",
  conversationId: "c",
  title: "Coffee",
  userInput: "A coffee please",
  reply: "To go?",
  analysisJson: JSON.stringify({
    natural: "Could I get a coffee?",
    is_correct: true,
  }),
  modifiers: null,
};
describe("sentence book", () => {
  it("keeps the newest rewrite and reply independently", () => {
    const entries = sentenceEntries([
      row,
      { ...row, id: "old", reply: "To  go?" },
    ]);
    expect(entries.map((e) => [e.id, e.side])).toEqual([
      ["new", "mine"],
      ["new", "partner"],
    ]);
  });
  it("skips unchanged answers, malformed feedback and hidden drills", () => {
    expect(
      sentenceEntries([
        {
          ...row,
          analysisJson: JSON.stringify({
            natural: row.userInput,
            is_correct: true,
          }),
        },
        { ...row, analysisJson: "{" },
      ]).map((e) => e.side),
    ).toEqual(["partner"]);
    expect(
      sentenceEntries([
        { ...row, modifiers: '{"drill":{"def":{"interaction":"say-hidden"}}}' },
      ]),
    ).toEqual([]);
  });
  it("includes gap translations and correction-only answers", () => {
    const result = sentenceEntries([
      {
        ...row,
        analysisJson:
          '{"expression_gap":{"target_expression":"One latte, please.","explanation":"Count"}}',
      },
      {
        ...row,
        analysisJson: '{"is_correct":false,"corrected":"A coffee, please."}',
      },
    ]);
    expect(result.filter((e) => e.side === "mine").map((e) => e.text)).toEqual([
      "One latte, please.",
      "A coffee, please.",
    ]);
  });
});
