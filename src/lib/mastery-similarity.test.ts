import { describe, expect, it } from "vitest";
import {
  findSimilarMasteryItems,
  masterySimilarity,
} from "./mastery-similarity";

const item = (key: string, label: string, type = "grammar", seenCount = 1) => ({
  key,
  label,
  type,
  seenCount,
});

describe("mastery similarity", () => {
  it("finds key/label drift for the same underlying item", () => {
    expect(
      masterySimilarity(
        item("grammar:article_usage", "Article usage"),
        item("grammar:articles", "Articles usage"),
      ),
    ).toBeGreaterThan(0.72);
  });

  it("does not compare items across mastery dimensions", () => {
    expect(
      masterySimilarity(
        item("grammar:make_do", "make vs do", "grammar"),
        item("collocation:make_do", "make vs do", "collocation"),
      ),
    ).toBe(0);
  });

  it("selects the item with more evidence as the merge target", () => {
    const [pair] = findSimilarMasteryItems([
      item("grammar:article_usage", "Article usage", "grammar", 8),
      item("grammar:articles", "Articles usage", "grammar", 2),
    ]);
    expect(pair.target.key).toBe("grammar:article_usage");
    expect(pair.source.key).toBe("grammar:articles");
  });

  it("does not suggest unrelated items", () => {
    expect(
      findSimilarMasteryItems([
        item("grammar:past_tense", "Past tense"),
        item("grammar:article_usage", "Articles"),
      ]),
    ).toEqual([]);
  });
});
