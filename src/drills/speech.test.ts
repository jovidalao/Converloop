import { describe, expect, it } from "vitest";
import { drillAutoSpeakEnabled, selectDrillSpeechText } from "./speech";

describe("drill speech policy", () => {
  it("resolves always/never independently and inherit from the global setting", () => {
    expect(drillAutoSpeakEnabled({ autoSpeak: "always" }, false)).toBe(true);
    expect(drillAutoSpeakEnabled({ autoSpeak: "never" }, true)).toBe(false);
    expect(drillAutoSpeakEnabled({ autoSpeak: "inherit" }, true)).toBe(true);
    expect(drillAutoSpeakEnabled({ autoSpeak: "inherit" }, false)).toBe(false);
  });

  it("selects the last non-empty line for mixed teaching replies", () => {
    const reply = "母语点评\n\nTry this target-language sentence.\n  ";
    expect(selectDrillSpeechText(reply, "last-line")).toBe(
      "Try this target-language sentence.",
    );
    expect(selectDrillSpeechText(reply, "full")).toBe(reply.trim());
  });
});
