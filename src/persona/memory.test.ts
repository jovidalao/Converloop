import { describe, expect, it } from "vitest";
import {
  defaultPersonaMemory,
  extractPersonaMemorySections,
  personaMemorySlice,
  validatePersonaMemoryUpdate,
} from "./memory";

describe("persona relationship memory", () => {
  it("creates the four stable sections", () => {
    expect(
      Object.keys(extractPersonaMemorySections(defaultPersonaMemory())),
    ).toEqual([
      "Shared context",
      "Ongoing threads",
      "Preferences this persona noticed",
      "My notes",
    ]);
  });

  it("preserves user notes from the current document", () => {
    const current = defaultPersonaMemory().replace(
      "## My notes\n",
      "## My notes\nKeep this exact sentence.\n",
    );
    const proposed = defaultPersonaMemory().replace(
      "## Shared context\n",
      "## Shared context\n- We discussed Hobart.\n",
    );
    const next = validatePersonaMemoryUpdate(current, proposed);
    const sections = extractPersonaMemorySections(next);
    expect(sections["Shared context"]).toContain("Hobart");
    expect(sections["My notes"]).toBe("Keep this exact sentence.");
  });

  it("rejects missing sections and oversized documents", () => {
    expect(() =>
      validatePersonaMemoryUpdate(defaultPersonaMemory(), "# bad"),
    ).toThrow("missing section");
    expect(() =>
      validatePersonaMemoryUpdate(
        defaultPersonaMemory(),
        defaultPersonaMemory().replace(
          "## Shared context\n",
          `## Shared context\n${"x".repeat(8_100)}`,
        ),
      ),
    ).toThrow("too long");
  });

  it("caps the prompt slice while retaining My notes", () => {
    const md = defaultPersonaMemory()
      .replace(
        "## Shared context\n",
        `## Shared context\n${"x".repeat(4_000)}\n`,
      )
      .replace("## My notes\n", "## My notes\nAlways call me Jo.\n");
    const slice = personaMemorySlice(md, { maxChars: 600 });
    expect(slice.length).toBeLessThanOrEqual(600);
    expect(slice).toContain("Always call me Jo.");
  });
});
