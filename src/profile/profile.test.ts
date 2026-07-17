import { describe, expect, it } from "vitest";
import { profileSliceForConversation } from "./profile";

const legacyMd = `# Learner Profile · Chinese → English · B1

## About me
- Frontend engineer in Hobart

## AI preferences
### Global
- Use Australian English.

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

describe("profileSliceForConversation", () => {
  it("includes learning evidence but excludes preferences and legacy personal facts", () => {
    const slice = profileSliceForConversation(legacyMd);
    expect(slice).toContain("## Working on\n- Articles");
    expect(slice).not.toContain("Practice preferences");
    expect(slice).not.toContain("Australian English");
    expect(slice).not.toContain("Frontend engineer");
    expect(slice).not.toContain("Hiking");
    expect(slice).not.toContain("Interview next Monday");
  });

  it("bounds long learning profiles", () => {
    const longMd = `${legacyMd.replace("- Articles", Array.from({ length: 100 }, (_, i) => `- item ${i}: ${"x".repeat(80)}`).join("\n"))}`;
    const slice = profileSliceForConversation(longMd, { maxChars: 900 });
    expect(slice.length).toBeLessThanOrEqual(900);
    expect(slice).toContain("[Profile trimmed for prompt budget]");
  });
});
