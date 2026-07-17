import { describe, expect, it } from "vitest";
import {
  ensureSections,
  parseProfile,
  SECTION_TITLES,
  serializeProfile,
} from "./parse";
import { sanityCheck } from "./sanity";

const md = `# Learner Profile · Chinese → English · B1

## Learning goals
- Speak naturally at work

## Practice preferences
### Global
- Use Australian English

## Working on
- Articles

## Comfortable with
- Simple past

## Avoids / rarely attempts
- Conditionals

## Recently introduced
- look forward to

## Expression gaps
- Politely declining
`;

describe("parseProfile", () => {
  it("round-trips the canonical learning-only sections", () => {
    const parsed = parseProfile(md);
    expect(parsed.sections.map((section) => section.title)).toEqual(
      SECTION_TITLES,
    );
    expect(parseProfile(serializeProfile(parsed))).toEqual(parsed);
    expect(sanityCheck(md, serializeProfile(parsed)).ok).toBe(true);
  });

  it("adds missing canonical sections and leaves unknown sections detectable", () => {
    const fixed = ensureSections(
      parseProfile(
        "# Learner Profile\n\n## Working on\n- x\n\n## About me\n- y\n",
      ),
    );
    expect(
      fixed.sections.slice(0, SECTION_TITLES.length).map((s) => s.title),
    ).toEqual(SECTION_TITLES);
    expect(fixed.sections.at(-1)?.title).toBe("About me");
  });
});
