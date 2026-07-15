import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

describe("selectable chat contexts", () => {
  it("uses theme-specific selection colors for legible dark selections", () => {
    const css = source("../index.css");
    const selectionRule = css.match(/::selection\s*\{[^}]+\}/)?.[0];
    const darkRule = css.match(/\.dark\s*\{[^}]+\}/)?.[0];

    expect(css).toContain("--selection-bg:");
    expect(css).toContain("--selection-fg:");
    expect(selectionRule ?? "").toContain("background: var(--selection-bg)");
    expect(selectionRule ?? "").toContain("color: var(--selection-fg)");
    expect(darkRule ?? "").toContain("--selection-bg:");
    expect(darkRule ?? "").toContain("--selection-fg:");
  });

  it("opts message text out of window dragging and into text selection", () => {
    const css = source("../index.css");
    const rule = css.match(/\[data-selectable-context\]\s*\{[^}]+\}/)?.[0];

    expect(rule).toBeTruthy();
    expect(rule ?? "").toContain("user-select: text");
    expect(rule ?? "").toContain("-webkit-user-select: text");
    expect(rule ?? "").toContain("app-region: no-drag");
    expect(rule ?? "").toContain("-webkit-app-region: no-drag");
  });

  it("marks streaming AI replies as selectable message text", () => {
    const chatView = source("./ChatView.tsx");
    const streamingReply = chatView.match(
      /streamingVisible\.trim\(\)\.length >= 2 && \([\s\S]*?<Markdown>\{streamingVisible\}<\/Markdown>[\s\S]*?\)/,
    )?.[0];

    expect(streamingReply).toContain("data-selectable-context");
  });
});
