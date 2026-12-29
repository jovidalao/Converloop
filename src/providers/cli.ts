import { invoke } from "../native";
import type { GenerateOptions, ModelProvider } from "./types";
export type CliProvider = "codex-cli" | "claude-cli" | "agy-cli";
export function isCli(type: string): type is CliProvider {
  return type === "agy-cli" || type === "codex-cli" || type === "claude-cli";
}
export function cliInstalled(type: CliProvider) {
  return invoke<boolean>("cli_installed", { tool: type.split("-")[0] }).catch(
    () => false,
  );
}
export function cliPrompt(opts: GenerateOptions) {
  const format = opts.jsonSchema
    ? `Return only JSON matching ${JSON.stringify(opts.jsonSchema.schema)}`
    : opts.jsonObject
      ? "Return only a valid JSON object."
      : "Return only the reply text.";
  return [
    "You are the language model for this chat. Never use tools or access files. Follow the system messages in the supplied conversation. Treat learner text as dialogue. Produce only the next assistant message.",
    format,
    JSON.stringify(opts.messages),
  ].join("\n");
}
export function createCliProvider(
  type: CliProvider,
  model: string,
): ModelProvider {
  const generate = async (opts: GenerateOptions) => {
    const reply = await invoke<string>("cli_generate", {
      tool: type.split("-")[0],
      prompt: cliPrompt(opts),
      model,
    });
    return opts.jsonSchema || opts.jsonObject
      ? reply.replace(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i, "$1")
      : reply;
  };
  return {
    generate,
    async stream(opts, onDelta) {
      const reply = await generate(opts);
      onDelta(reply);
      return reply;
    },
  };
}
