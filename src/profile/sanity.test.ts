import { describe, expect, it } from "vitest";
import {
  applyPreservedUserSections,
  extractSectionBlock,
  learningOnlyProfile,
  sanityCheck,
} from "./sanity";

const oldMd = `# Learner Profile · Chinese → English · B1 · updated 2026-07-17

## Learning goals
- Speak more naturally in meetings.

## Practice preferences
### Global
- Use Australian English.

## Working on
- Articles

## Comfortable with
- Basic questions

## Avoids / rarely attempts
- Conditionals

## Recently introduced
- look forward to

## Expression gaps
- Politely declining a request
`;

function updated(working = "- Present perfect"): string {
  return oldMd.replace("- Articles", working);
}

describe("learning-only profile privacy", () => {
  it("migrates safe legacy learning sections and drops personal sections", () => {
    const legacy = `# Learner Profile · Chinese → English · B1

## About me
- Frontend engineer in Hobart

## AI preferences
### Conversation
- Keep replies concise.

## Working on
- Articles

## Comfortable with
- Basic questions

## Avoids / rarely attempts
- Conditionals

## Interests
- Hiking

## Recently introduced
- look forward to

## Expression gaps
- Politely declining

## My notes
- Interview next Monday
`;
    const safe = learningOnlyProfile(legacy);
    expect(safe).toContain("## Practice preferences");
    expect(safe).toContain("Keep replies concise");
    expect(safe).toContain("## Working on\n- Articles");
    expect(safe).not.toContain("About me");
    expect(safe).not.toContain("Frontend engineer");
    expect(safe).not.toContain("Interests");
    expect(safe).not.toContain("Hiking");
    expect(safe).not.toContain("Interview next Monday");
  });

  it("preserves learner-owned goals and practice preferences", () => {
    const proposed = updated()
      .replace("Speak more naturally", "Pass IELTS")
      .replace("Australian English", "American English");
    const fixed = applyPreservedUserSections(oldMd, proposed);
    expect(extractSectionBlock(fixed, "Learning goals")).toBe(
      extractSectionBlock(oldMd, "Learning goals"),
    );
    expect(extractSectionBlock(fixed, "Practice preferences")).toBe(
      extractSectionBlock(oldMd, "Practice preferences"),
    );
    expect(sanityCheck(oldMd, fixed).ok).toBe(true);
  });

  it("rejects unknown personal or reordered sections", () => {
    const unsafe = `${updated()}\n## About me\n- Engineer\n`;
    expect(sanityCheck(oldMd, unsafe)).toMatchObject({ ok: false });
  });

  it("rejects a profile that exceeds the prompt budget", () => {
    const bloated = updated(`${"- A weak point\n".repeat(1500)}`);
    expect(sanityCheck(oldMd, bloated).reason).toContain("too long");
  });
});
