import { describe, expect, it } from "vitest";
import { safeErrorMessage } from "./safe-error";

describe("safeErrorMessage", () => {
  it("redacts common credentials while keeping the diagnostic", () => {
    expect(
      safeErrorMessage(
        '401 authorization: Bearer abc.def-123, api_key="secret-value" sk-supersecret123',
      ),
    ).toBe(
      '401 authorization: Bearer [redacted], api_key="[redacted]" [redacted]',
    );
  });

  it("caps unbounded provider response bodies", () => {
    const result = safeErrorMessage("x".repeat(10_000));
    expect(result.length).toBe(4_001);
    expect(result.endsWith("…")).toBe(true);
  });

  it("accepts non-Error thrown values", () => {
    expect(safeErrorMessage({ reason: "offline" })).toBe("[object Object]");
  });
});
