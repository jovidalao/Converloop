import { describe, expect, it } from "vitest";
import { buildMimoChatCompletionsUrl } from "./mimo";

describe("buildMimoChatCompletionsUrl", () => {
  it("appends the chat completions path to a configured MiMo gateway", () => {
    expect(buildMimoChatCompletionsUrl("https://example.test/v1/")).toBe(
      "https://example.test/v1/chat/completions",
    );
  });

  it("rejects an empty Base URL before reqwest sees it", () => {
    expect(() => buildMimoChatCompletionsUrl("")).toThrow(
      "Please configure the MiMo Base URL",
    );
  });

  it("rejects malformed Base URLs before reqwest sees them", () => {
    expect(() => buildMimoChatCompletionsUrl("api.example.test/v1")).toThrow(
      "MiMo Base URL must start with http:// or https://.",
    );
  });
});
