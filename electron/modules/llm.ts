import { createHash } from "node:crypto";
import { net } from "electron";
import {
  catalogEndpoints,
  chatModelIds,
  codexModels,
  hasCatalog,
  mPlanModels,
  validPlanResponse,
} from "../../src/providers/catalog";
import { localEndpoint, modelIds } from "../../src/providers/local";
import type { CommandArgs, CommandChannel } from "../ipc";
import { resolveOAuthAccess } from "./oauth";
import { readSecret } from "./secrets";

// Generic LLM HTTP. This only sends requests and forwards responses; provider
// formats stay in the TypeScript ModelProvider implementations so agent-core
// remains provider-agnostic.
//
// Requests are made here rather than in the renderer for two durable reasons:
// the page cannot reach provider origins under its
// CSP, and stored credentials are never handed to renderer JavaScript — they are
// resolved in this process and written straight into an outbound header.
//
// Electron's net.fetch is used instead of global fetch: it goes through
// Chromium's network stack, so system proxy settings apply, and it imposes no
// body timeout on responses that stream for minutes.

export type CredentialScheme =
  | "bearer"
  | "anthropic_api_key"
  | "gemini_api_key"
  | "mimo_api_key"
  | "claude_oauth"
  | "codex_oauth";

export interface CredentialRequest {
  account: string;
  scheme: CredentialScheme;
}

interface ResolvedCredential {
  secret: string;
  scheme: CredentialScheme;
  accountId?: string;
}

const BEARER_ACCOUNTS = new Set([
  "openai_api_key",
  "deepseek_api_key",
  "openrouter_api_key",
  "xai_api_key",
  "mistral_api_key",
  "qwen_api_key",
  "moonshot_api_key",
  "glm_api_key",
  "minimax_api_key",
  "minimax-plan_api_key",
]);

/** Each scheme accepts only its own fixed account, decided here and not by the caller. */
function credentialAccountAllowed(
  account: string,
  scheme: CredentialScheme,
): boolean {
  switch (scheme) {
    case "bearer":
      return BEARER_ACCOUNTS.has(account);
    case "anthropic_api_key":
      return account === "anthropic_api_key";
    case "gemini_api_key":
      return account === "gemini_api_key";
    case "mimo_api_key":
      return account === "mimo_tts_api_key";
    case "claude_oauth":
      return account === "claude-oauth_oauth";
    case "codex_oauth":
      return account === "codex-oauth_oauth";
    default:
      return false;
  }
}

async function resolveCredential(
  credential: CredentialRequest | null | undefined,
): Promise<ResolvedCredential | null> {
  if (!credential) return null;
  if (!credentialAccountAllowed(credential.account, credential.scheme)) {
    throw new Error("credential_request_invalid");
  }
  if (
    credential.scheme === "claude_oauth" ||
    credential.scheme === "codex_oauth"
  ) {
    const access = await resolveOAuthAccess(
      credential.scheme === "claude_oauth" ? "claude-oauth" : "codex-oauth",
    );
    return {
      secret: access.access,
      scheme: credential.scheme,
      accountId: access.accountId,
    };
  }
  const secret = await readSecret(credential.account);
  if (secret === null) throw new Error("secret_not_found");
  return { secret, scheme: credential.scheme };
}

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "x-goog-api-key",
  "api-key",
  "chatgpt-account-id",
]);

/**
 * Caller headers are copied except content-type (set once, here) and any auth
 * header: credentials come only from the vault, so a renderer cannot smuggle one
 * in or override the resolved value.
 */
function buildHeaders(
  headers: Record<string, string>,
  credential: ResolvedCredential | null,
): Record<string, string> {
  const out: Record<string, string> = { "Content-Type": "application/json" };
  for (const [key, value] of Object.entries(headers ?? {})) {
    const name = key.toLowerCase();
    if (name === "content-type" || SENSITIVE_HEADERS.has(name)) continue;
    out[key] = value;
  }
  if (!credential) return out;
  switch (credential.scheme) {
    case "bearer":
    case "claude_oauth":
    case "codex_oauth":
      out.Authorization = `Bearer ${credential.secret}`;
      break;
    case "anthropic_api_key":
      out["x-api-key"] = credential.secret;
      break;
    case "gemini_api_key":
      out["x-goog-api-key"] = credential.secret;
      break;
    case "mimo_api_key":
      out["api-key"] = credential.secret;
      break;
  }
  if (credential.accountId) out["chatgpt-account-id"] = credential.accountId;
  return out;
}

let verifiedPlan: { fingerprint: string; expires: number } | undefined;
async function requirePlan(key: string) {
  const fingerprint = createHash("sha256").update(key).digest("hex");
  if (
    verifiedPlan?.fingerprint === fingerprint &&
    Date.now() < verifiedPlan.expires
  )
    return;
  const response = await net.fetch(
    "https://api.minimax.io/backend/account/token_plan/remains_percent",
    {
      headers: { Authorization: `Bearer ${key}` },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!response.ok || !validPlanResponse(await response.json()))
    throw Error("MiniMax M Plan: subscription key verification failed");
  verifiedPlan = { fingerprint, expires: Date.now() + 300_000 };
}

async function send(args: CommandArgs): Promise<Response> {
  const url = String(args.url ?? "");
  const credential = await resolveCredential(
    args.credential as CredentialRequest | null,
  );
  if (
    (args.credential as CredentialRequest | undefined)?.account ===
    "minimax-plan_api_key"
  ) {
    if (
      !credential ||
      url !== `${catalogEndpoints.minimax}/chat/completions` ||
      !mPlanModels.includes(String((args.body as { model: string })?.model))
    )
      throw Error("Invalid M Plan endpoint or model");
    await requirePlan(credential.secret);
  }
  return net.fetch(credential ? url : localEndpoint(url), {
    redirect: "error",
    method: "POST",
    headers: buildHeaders(
      (args.headers ?? {}) as Record<string, string>,
      credential,
    ),
    body: JSON.stringify(args.body ?? {}),
  });
}

export const llmCommands = {
  provider_models: async (args: CommandArgs) => {
    const chatgpt = args.provider === "codex-oauth";
    const type = chatgpt ? "openai" : String(args.provider);
    if (!hasCatalog(type)) throw Error("Unknown provider");
    const credential = await resolveCredential(
      chatgpt
        ? { account: "codex-oauth_oauth", scheme: "codex_oauth" }
        : {
            account: `${type}_api_key`,
            scheme:
              type === "anthropic"
                ? "anthropic_api_key"
                : type === "gemini"
                  ? "gemini_api_key"
                  : "bearer",
          },
    );
    const headers = buildHeaders(
      type === "anthropic" ? { "anthropic-version": "2023-06-01" } : {},
      credential,
    );
    const url = new URL(`${catalogEndpoints[type]}/models`);
    if (type === "gemini") url.searchParams.set("pageSize", "1000");
    if (type === "anthropic") url.searchParams.set("limit", "1000");
    const response = await net.fetch(url.href, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error("Model catalog unavailable");
    const body = await response.json();
    return chatgpt ? codexModels(body) : chatModelIds(type, body);
  },
  local_models: async (args: CommandArgs) => {
    const response = await net.fetch(
      `${localEndpoint(String(args.baseUrl))}/models`,
      { redirect: "error", signal: AbortSignal.timeout(5000) },
    );
    if (!response.ok) throw Error("Local model list unavailable");
    return modelIds(await response.json());
  },
  /** Non-streaming: the full body on success, `HTTP <code>: <body>` on failure. */
  llm_request: async (args: CommandArgs) => {
    const response = await send(args);
    const text = await response.text();
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${text}`);
    return text;
  },

  /** Streaming: forward raw response text chunks; TypeScript assembles the SSE. */
  llm_stream: async (args: CommandArgs) => {
    const response = await send(args);
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`HTTP ${response.status}: ${text}`);
    }
    const onChunk = args.onChunk as CommandChannel<string> | undefined;
    const body = response.body;
    if (!body) return;
    // TextDecoder with stream:true holds back an incomplete trailing sequence, so
    // a multi-byte character split across two network chunks — routine for CJK —
    // is never decoded into a replacement character on either side of the split.
    const decoder = new TextDecoder("utf-8");
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      if (text) onChunk?.send(text);
    }
    // Flush: a stream that ended mid-sequence is genuinely truncated.
    const tail = decoder.decode();
    if (tail) onChunk?.send(tail);
  },
};
