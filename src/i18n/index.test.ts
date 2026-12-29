import { describe, expect, it, vi } from "vitest";
import { en } from "./en";
import { staticT, UI_LOCALES } from "./index";
import { zh } from "./zh";

function leafMessages(
  tree: Record<string, unknown>,
  prefix = "",
): Map<string, string> {
  const leaves = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      leaves.set(path, value);
      continue;
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [childPath, childValue] of leafMessages(
        value as Record<string, unknown>,
        path,
      )) {
        leaves.set(childPath, childValue);
      }
    }
  }
  return leaves;
}

function placeholders(message: string): string[] {
  return [...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

describe("i18n locale resources", () => {
  it("registers the requested interface languages", () => {
    expect(UI_LOCALES.map((l) => l.value)).toEqual([
      "en",
      "es",
      "pt",
      "zh-CN",
      "zh-TW",
      "ar",
      "hi",
      "ru",
      "fr",
      "tr",
      "vi",
      "id",
      "ja",
      "de",
      "bn",
      "pl",
      "it",
      "ko",
      "th",
      "uk",
    ]);
  });

  it("migrates the legacy zh locale to Simplified Chinese", () => {
    vi.stubGlobal("localStorage", { getItem: () => "zh" });
    expect(staticT("common.save")).toBe("保存");
    vi.unstubAllGlobals();
  });

  it("keeps English and Chinese leaf keys complete and aligned", () => {
    const english = leafMessages(en);
    const chinese = leafMessages(zh);

    expect([...chinese.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [key, value] of [...english, ...chinese]) {
      expect(value.trim(), `${key} must not be empty`).not.toBe("");
    }
  });

  it("keeps interpolation placeholders aligned between English and Chinese", () => {
    const english = leafMessages(en);
    const chinese = leafMessages(zh);

    for (const [key, message] of english) {
      expect(placeholders(chinese.get(key) ?? ""), key).toEqual(
        placeholders(message),
      );
    }
  });

  it("labels the reply-ideas entry in English and Chinese", () => {
    expect(en.replyIdeas.title).toBe("Reply ideas");
    expect(zh.replyIdeas.title).toBe("回复思路");
  });
});
