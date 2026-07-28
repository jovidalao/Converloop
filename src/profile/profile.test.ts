import { describe, expect, it } from "vitest";
import { loadConfig } from "../config";
import {
  defaultProfile,
  profileForConfig,
  profileTargetLanguageScope,
} from "./profile";

describe("active-language learner profile", () => {
  const baseConfig = loadConfig();

  it("keeps a matching language projection", () => {
    const english = defaultProfile(baseConfig).replace(
      "## Working on\n-",
      "## Working on\n- grammar:articles",
    );
    expect(profileForConfig(english, baseConfig)).toContain("grammar:articles");
    expect(profileTargetLanguageScope(english)).toBe("en");
  });

  it("drops derived sections from another language but preserves explicit choices", () => {
    const english = defaultProfile(baseConfig)
      .replace("## Learning goals\n-", "## Learning goals\n- Speak at work")
      .replace(
        "### Conversation\n",
        "### Conversation\n- Prefer short replies\n",
      )
      .replace("## Working on\n-", "## Working on\n- grammar:english_articles");
    const spanishConfig = { ...baseConfig, targetLanguage: "Spanish" };

    const projected = profileForConfig(english, spanishConfig);

    expect(profileTargetLanguageScope(projected)).toBe("es");
    expect(projected).toContain("Speak at work");
    expect(projected).toContain("Prefer short replies");
    expect(projected).not.toContain("grammar:english_articles");
  });
});
