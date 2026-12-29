import { describe, expect, it, vi } from "vitest";
import {
  argumentsFor,
  catalogIds,
  finalAnswer,
} from "../../backend/modules/cli";
import { llmCommands } from "../../backend/modules/llm";
import { providerModels } from "../config";
import { catalogEndpoints, chatModelIds } from "./catalog";
import { buildBody } from "./openai";

const http = vi.hoisted(() => vi.fn());
vi.mock("../../backend/host", () => ({ net: { fetch: http } }));
vi.mock("../../backend/modules/secrets", () => ({
  readSecret: async (account: string) => account,
}));
vi.mock("../../backend/modules/oauth", () => ({
  resolveOAuthAccess: async () => ({
    access: "chatgpt-token",
    accountId: "selected",
  }),
}));

describe("CLI catalogs", () => {
  it("keeps only visible IDs and removes duplicates and flags", () => {
    expect(
      catalogIds(
        "codex",
        JSON.stringify({
          models: [
            { slug: "new", visibility: "list" },
            { slug: "hidden", visibility: "hide" },
            { slug: "--bad", visibility: "list" },
            { slug: "new", visibility: "list" },
          ],
        }),
      ),
    ).toEqual(["new"]);
    expect(
      catalogIds(
        "claude",
        JSON.stringify({
          type: "control_response",
          response: {
            request_id: "catalog",
            response: {
              models: [
                { value: "default", resolvedModel: "opus-x" },
                { value: "opus", resolvedModel: "opus-x" },
                { value: "sonnet" },
              ],
            },
          },
        }),
      ),
    ).toEqual(["opus-x", "sonnet"]);
    expect(catalogIds("agy", "Fetching models...\nnew-id\tName\n")).toEqual([
      "new-id",
    ]);
    expect(() => catalogIds("agy", "not logged in")).toThrow();
  });
  it("accepts only the successful agy result and denies tools", () => {
    const argv = argumentsFor("agy", "gemini-4-neon-low");
    expect(argv).toContain("--sandbox");
    expect(
      JSON.parse(argv[argv.indexOf("--settings") + 1]).permissions.deny,
    ).toContain("command(*)");
    expect(
      finalAnswer(
        "agy",
        '{"event":"init"}\n{"event":"result","result":{"status":"SUCCESS","response":"pong"}}',
      ),
    ).toBe("pong");
    expect(() =>
      finalAnswer(
        "agy",
        '{"event":"result","result":{"status":"ERROR","response":"partial"}}',
      ),
    ).toThrow();
  });
  it("replaces the previous list without replacing the chosen model or manually verified IDs", () => {
    const settings = {
      baseUrl: "",
      model: "old",
      customModels: ["custom", "new"],
      catalog: ["new"],
    };
    expect(providerModels("codex-cli", settings).map((m) => m.model)).toEqual([
      "default",
      "new",
      "custom",
    ]);
    expect(providerModels("openai", settings).map((m) => m.model)).toEqual([
      "new",
      "custom",
    ]);
    expect(settings.model).toBe("old");
  });
});
describe("provider discovery and plan routing", () => {
  it("keeps only text generation models", () => {
    expect(
      chatModelIds("gemini", {
        models: [
          {
            name: "models/flash",
            supportedGenerationMethods: ["generateContent"],
          },
          {
            name: "models/other",
            supportedGenerationMethods: ["embedContent"],
          },
        ],
      }),
    ).toEqual(["flash"]);
    expect(
      chatModelIds("openai", {
        data: [
          { id: "gpt-image-1" },
          { id: "new" },
          { id: "tts-1" },
          { id: "new" },
          { id: "old", status: "retired" },
          { id: "text-embedding-3-small" },
        ],
      }),
    ).toEqual(["new"]);
  });
  it("pins catalog requests to the official host and returns only IDs", async () => {
    http
      .mockReset()
      .mockResolvedValueOnce(
        Response.json({ data: [{ id: "new", internal: 42 }] }),
      );
    await expect(
      llmCommands.provider_models({
        provider: "anthropic",
        baseUrl: "https://example.org",
      }),
    ).resolves.toEqual(["new"]);
    expect(http).toHaveBeenCalledWith(
      "https://api.anthropic.com/v1/models?limit=1000",
      expect.objectContaining({
        redirect: "error",
        headers: expect.objectContaining({ "x-api-key": "anthropic_api_key" }),
      }),
    );
    await expect(
      llmCommands.provider_models({ provider: "__proto__" }),
    ).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("uses the selected ChatGPT login, never the OpenAI API key", async () => {
    http.mockReset().mockResolvedValueOnce(
      Response.json({
        models: [
          { slug: "visible", visibility: "list" },
          { slug: "hidden", visibility: "hide" },
        ],
      }),
    );
    await expect(
      llmCommands.provider_models({ provider: "codex-oauth" }),
    ).resolves.toEqual(["visible"]);
    expect(http).toHaveBeenCalledWith(
      "https://api.openai.com/v1/models",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer chatgpt-token",
          "chatgpt-account-id": "selected",
        }),
      }),
    );
  });
  it("rejects unknown plan models, untrusted endpoints and unverified keys before sending a prompt", async () => {
    http.mockReset();
    const body = buildBody(
      {
        baseUrl: catalogEndpoints.minimax,
        model: "MiniMax-M4",
        credential: null,
      },
      {
        messages: [{ role: "user", content: "private" }],
        temperature: 0,
        maxTokens: 64,
      },
      false,
    );
    expect(body).not.toHaveProperty("temperature");
    expect(body.reasoning_effort).toBe("low");
    const args = {
      url: `${catalogEndpoints.minimax}/chat/completions`,
      credential: { account: "minimax-plan_api_key", scheme: "bearer" },
      body,
    };
    await expect(
      llmCommands.llm_request({ ...args, url: "https://example.org" }),
    ).rejects.toThrow();
    await expect(
      llmCommands.llm_request({
        ...args,
        body: { model: "MiniMax-M4-Highspeed" },
      }),
    ).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
    http.mockResolvedValueOnce(
      Response.json({ base_resp: { status_code: 1003 } }),
    );
    await expect(llmCommands.llm_request(args)).rejects.toThrow(/verification/);
    expect(http.mock.calls[0][1]).not.toHaveProperty("body");
    http
      .mockResolvedValueOnce(
        Response.json({
          base_resp: { status_code: 0 },
          model_remains: [{ model_name: "general" }],
        }),
      )
      .mockResolvedValueOnce(new Response("pong"));
    await expect(llmCommands.llm_request(args)).resolves.toBe("pong");
    expect(http.mock.calls[2][1].headers.Authorization).toBe(
      "Bearer minimax-plan_api_key",
    );
  });
});
