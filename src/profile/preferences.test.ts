import { describe, expect, it } from "vitest";
import {
  appendClassifiedPreferences,
  correctionPreferenceFlags,
  formatExperiencePreferences,
  preferencesFromProfile,
  updateProfilePreference,
} from "./preferences";

const md = `# Learner Profile

## Learning goals
- Speak more naturally

## Practice preferences
### Global
- Use Australian English.

### Conversation
- Keep replies concise.

### Correction
- I use voice input; ignore pure capitalization and punctuation issues.

### Lessons
- Drill one pattern at a time.

### Reading help
- Keep translations colloquial.

## Working on
- Articles

## Comfortable with

## Avoids / rarely attempts

## Recently introduced

## Expression gaps
`;

describe("practice preferences", () => {
  it("extracts, scopes, updates, and classifies preferences", () => {
    expect(preferencesFromProfile(md).global).toContain("Australian English");
    expect(formatExperiencePreferences(md, "conversation")).toContain(
      "Keep replies concise",
    );
    const updated = updateProfilePreference(md, "reading", "- Explain idioms.");
    expect(updated).toContain("## Practice preferences");
    expect(updated).toContain("- Explain idioms.");
    const classified = appendClassifiedPreferences(updated, [
      { scope: "tutor", instruction: "Only flag meaning-changing errors." },
    ]);
    expect(preferencesFromProfile(classified).tutor).toContain(
      "meaning-changing",
    );
  });

  it("derives deterministic correction filters", () => {
    expect(correctionPreferenceFlags(md)).toEqual({
      ignoreCapitalizationIssues: true,
      ignorePunctuationIssues: true,
    });
  });
});
