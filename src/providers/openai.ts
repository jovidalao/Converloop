import { Channel, invoke } from "../native";
import type {
  ChatMessage,
  FinishReason,
  GenerateOptions,
  JsonSchemaSpec,
  ModelProvider,
  NativeCredential,
  Usage,
} from "./types";

// OpenAI-compatible adapter: covers OpenAI / OpenRouter / LM Studio and similar.
// HTTP uses the desktop service’s llm_request / llm_stream (bypasses CORS + true streaming).
export interface OpenAIConfig {
  baseUrl: string; // e.g. https://api.openai.com/v1
  credential: NativeCredential | null;
  model: string;
  /** When the endpoint can't honor response_format:json_schema (many non-OpenAI vendors: DeepSeek/Qwen/Kimi/GLM/MiniMax),
   *  downgrade json_schema requests to json_object up front and put the schema in the prompt instead. */
  jsonObjectFallback?: boolean;
}

type Body = Record<string, unknown>;

// Inline the JSON schema into the prompt as a reminder so a model answering in plain json_object mode still knows the
// exact shape. Appends to the first system message (or prepends one). Mirrors the tutor's manual fallback, applied
// centrally so every agent — not just the tutor — degrades cleanly on endpoints without json_schema support.
export function withSchemaReminder(
  messages: ChatMessage[],
  schema: JsonSchemaSpec,
): ChatMessage[] {
  const reminder = `Respond with ONE JSON object only (no markdown, no commentary). It MUST match this JSON schema:\n${JSON.stringify(schema.schema)}`;
  const firstSystem = messages.findIndex((m) => m.role === "system");
  if (firstSystem === -1)
    return [{ role: "system", content: reminder }, ...messages];
  return messages.map((m, i) =>
    i === firstSystem ? { ...m, content: `${m.content}\n\n${reminder}` } : m,
  );
}

// Agents may send several system messages (stable prefix vs per-turn data — see the Anthropic
// adapter, which turns them into separate cache blocks). Many OpenAI-compatible chat templates
// only honor the first system message, so for this wire format merge them into one, keeping the
// exact joined text the agents produced before the split.
export function mergeSystemMessages(messages: ChatMessage[]): ChatMessage[] {
  const systemTexts = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content);
  if (systemTexts.length <= 1) return messages;
  return [
    { role: "system", content: systemTexts.join("\n\n") },
    ...messages.filter((m) => m.role !== "system"),
  ];
}

/** Matches the official chat/completions request body; exported for unit tests. */
export function buildBody(
  cfg: OpenAIConfig,
  opts: GenerateOptions,
  stream: boolean,
): Body {
  const merged = mergeSystemMessages(opts.messages);
  const body: Body = { model: cfg.model, messages: merged, stream };
  // Ask for a final usage chunk on streamed responses (prompt_tokens = real context size). Endpoints that don't
  // support stream_options ignore it, and we silently fall back to the local estimate.
  if (stream) body.stream_options = { include_usage: true };
  // Same sampling and output limits as the mobile adapters. Relays keep
  // their own max_tokens wire format even for vendor-prefixed model IDs.
  const name = cfg.model.toLowerCase().split("/").pop() ?? "";
  const reasoning =
    /^o[134](?:-|$)/.test(name) || Number(/^gpt-(\d+)/.exec(name)?.[1]) >= 5;
  const minimax =
    cfg.baseUrl.replace(/\/+$/, "") === "https://api.minimax.io/v1" &&
    /^(MiniMax-M(4|3\.1-Flash)|DeepSeek-Flash)/i.test(cfg.model);
  if (minimax) body.reasoning_effort = "low";
  const fixedSampling =
    minimax ||
    reasoning ||
    name.includes("claude") ||
    Number(/^gemini-(\d+)/.exec(name)?.[1]) >= 3;
  if (opts.temperature !== undefined && !fixedSampling)
    body.temperature = opts.temperature;
  if (opts.maxTokens !== undefined)
    body[
      reasoning && !cfg.model.includes("/")
        ? "max_completion_tokens"
        : "max_tokens"
    ] = minimax ? Math.max(1024, opts.maxTokens) : opts.maxTokens;
  if (opts.jsonSchema && cfg.jsonObjectFallback) {
    // Provider can't enforce json_schema → ask for a plain JSON object and carry the schema in the prompt.
    body.response_format = { type: "json_object" };
    body.messages = withSchemaReminder(merged, opts.jsonSchema);
  } else if (opts.jsonSchema) {
    body.response_format = {
      type: "json_schema",
      json_schema: {
        name: opts.jsonSchema.name,
        schema: opts.jsonSchema.schema,
        strict: false,
      },
    };
  } else if (opts.jsonObject) {
    body.response_format = { type: "json_object" };
  }
  return body;
}

/** Compatible with content / parsed / legacy text fields and similar. */
export function extractOpenAIMessageContent(json: unknown): string {
  const root = json as {
    error?: { message?: string };
    choices?: {
      message?: {
        content?: string | null;
        parsed?: unknown;
        refusal?: string | null;
      };
      text?: string;
    }[];
  };
  if (root.error?.message) throw new Error(root.error.message);

  const choice = root.choices?.[0];
  if (!choice) return "";

  const msg = choice.message;
  if (msg?.refusal) throw new Error(msg.refusal);

  if (msg?.parsed !== undefined && msg.parsed !== null) {
    return typeof msg.parsed === "string"
      ? msg.parsed
      : JSON.stringify(msg.parsed);
  }
  if (typeof msg?.content === "string" && msg.content.length > 0)
    return msg.content;
  if (typeof choice.text === "string") return choice.text;
  return msg?.content ?? "";
}

function authHeaders(): Record<string, string> {
  return { "Content-Type": "application/json" };
}

function endpoint(cfg: OpenAIConfig): string {
  return `${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`;
}

function finishReason(raw: string | null | undefined): FinishReason | null {
  if (!raw) return null;
  const kind =
    raw === "stop"
      ? "stop"
      : raw === "length"
        ? "length"
        : raw === "content_filter"
          ? "content_filter"
          : raw === "tool_calls" || raw === "function_call"
            ? "tool_use"
            : "other";
  return { kind, raw, provider: "openai" };
}

// Extract delta.content from a batch of SSE lines already split by \n, accumulate and invoke callback.
// The trailing usage chunk (choices: [], usage: {...}, emitted when stream_options.include_usage is set) carries
// prompt_tokens = the real prompt size.
export function consumeSseLines(
  lines: string[],
  onDelta: (delta: string) => void,
): { text: string; finishReason: FinishReason | null; usage?: Usage } {
  let acc = "";
  let finalReason: FinishReason | null = null;
  let usage: Usage | undefined;
  for (const line of lines) {
    const t = line.trim();
    if (!t.startsWith("data:")) continue;
    const data = t.slice(5).trim();
    if (data === "" || data === "[DONE]") continue;
    try {
      const json = JSON.parse(data);
      const delta: string | undefined = json.choices?.[0]?.delta?.content;
      if (delta) {
        acc += delta;
        onDelta(delta);
      }
      finalReason =
        finishReason(json.choices?.[0]?.finish_reason) ?? finalReason;
      if (json.usage?.prompt_tokens != null) {
        usage = {
          inputTokens: json.usage.prompt_tokens,
          outputTokens: json.usage.completion_tokens ?? undefined,
        };
      }
    } catch {
      // Partial JSON or keep-alive, ignore (complete line will be assembled in subsequent chunks)
    }
  }
  return { text: acc, finishReason: finalReason, usage };
}

export function createOpenAIProvider(cfg: OpenAIConfig): ModelProvider {
  const url = endpoint(cfg);
  return {
    async generate(opts) {
      const text = await invoke<string>("llm_request", {
        url,
        headers: authHeaders(),
        body: buildBody(cfg, opts, false),
        credential: cfg.credential,
      });
      const json = JSON.parse(text);
      const content = extractOpenAIMessageContent(json);
      // Report the finish reason so callers can tell an empty response apart (length = reasoning ate the
      // token budget; content_filter = blocked; stop with empty text = endpoint ignored response_format).
      const reason = finishReason(json?.choices?.[0]?.finish_reason);
      if (reason) opts.onFinish?.(reason);
      return content;
    },

    async stream(opts, onDelta) {
      let full = "";
      let buffer = "";
      let finalReason: FinishReason | null = null;
      let usage: Usage | undefined;
      const channel = new Channel<string>();
      channel.onmessage = (chunk) => {
        buffer += chunk;
        const parts = buffer.split("\n");
        buffer = parts.pop() ?? ""; // keep the possibly-incomplete last line
        const consumed = consumeSseLines(parts, onDelta);
        full += consumed.text;
        finalReason = consumed.finishReason ?? finalReason;
        if (consumed.usage) usage = { ...usage, ...consumed.usage };
      };
      await invoke("llm_stream", {
        url,
        headers: authHeaders(),
        body: buildBody(cfg, opts, true),
        credential: cfg.credential,
        onChunk: channel,
      });
      // Finalize: flush complete lines remaining in buffer (prevent missing the last chunk)
      if (buffer.trim()) {
        const consumed = consumeSseLines([buffer], onDelta);
        full += consumed.text;
        finalReason = consumed.finishReason ?? finalReason;
        if (consumed.usage) usage = { ...usage, ...consumed.usage };
      }
      if (finalReason) opts.onFinish?.(finalReason);
      if (usage) opts.onUsage?.(usage);
      return full;
    },
  };
}
