import { describe, expect, it } from "vitest";
import {
  argumentsFor,
  cliCommands,
  finalAnswer,
} from "../../electron/modules/cli";
import { cliPrompt } from "./cli";
import { localEndpoint, modelIds } from "./local";

describe("local AI transports", () => {
  it("limits local servers to loopback without credentials", () => {
    for (const host of [
      "https://localhost.example",
      "http://localhost@host",
      "http://user:pwd@localhost",
      "http://192.168.1.5",
      "file:///etc",
      "https://localhost?key=unsafe",
    ])
      expect(() => localEndpoint(host)).toThrow();
    expect(localEndpoint("http://[::1]:1234/v1/")).toBe("http://[::1]:1234/v1");
    expect(
      modelIds({
        data: [
          { id: "model:1" },
          { id: "model:1" },
          { id: null },
          null,
          { id: "" },
        ],
      }),
    ).toEqual(["model:1"]);
  });
  it("never accepts arbitrary executables or model flags", async () => {
    await expect(
      cliCommands.cli_installed({ tool: "/bin/zsh" }),
    ).rejects.toThrow();
    for (const model of ["--help", "abc --profile", "../test", "x;id", ""])
      expect(() => argumentsFor("codex", model)).toThrow();
    expect(argumentsFor("codex", "default")).toEqual(
      expect.arrayContaining([
        "read-only",
        "--ignore-user-config",
        "--ephemeral",
        "--no-subagents",
        "--no-read-memories",
        "-",
      ]),
    );
    expect(argumentsFor("claude", "sonnet").join(" ")).toContain(
      "--tools  --strict-mcp-config",
    );
  });
  it("extracts just the final response and fails closed", () => {
    const item = (text: string, phase: string) =>
      JSON.stringify({
        type: "item.completed",
        item: { type: "agent_message", phase, text },
      });
    expect(
      finalAnswer(
        "codex",
        [
          item("draft", "commentary"),
          item("练习", "final_answer"),
          '{"type":"turn.completed"}',
        ].join("\n"),
      ),
    ).toBe("练习");
    expect(() => finalAnswer("codex", item("draft", "commentary"))).toThrow();
    expect(() =>
      finalAnswer("claude", '{"is_error":true,"result":"private error"}'),
    ).toThrow(/sign-in/);
    expect(finalAnswer("claude", '{"result":"pong"}')).toBe("pong");
    expect(
      cliPrompt({
        messages: [{ role: "user", content: "你好" }],
        jsonObject: true,
      }),
    ).toContain("valid JSON");
  });
});
