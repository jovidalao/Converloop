import http from "node:http";
import { net } from "electron";
import type { CommandArgs } from "../ipc";
import { readSecret, writeSecret } from "./secrets";

// OAuth callback capture for subscription login (Claude Pro/Max, ChatGPT Codex).
// The browser redirects to http://localhost:<port><path>, so a one-shot loopback
// HTTP server captures ?code=&state=, shows a "you can close this" page, and
// resolves.
//
// PKCE and browser navigation stay in the renderer, but token exchange,
// persistence and refresh live here: access and refresh tokens are written
// straight into the OS vault and never returned to JavaScript.

const SUCCESS_HTML = `<!doctype html><meta charset=utf-8><title>登录完成</title>\
<body style="font-family:-apple-system,system-ui,sans-serif;display:flex;align-items:center;\
justify-content:center;height:100vh;margin:0;background:#1c1c1e;color:#f2f2f7">\
<div style="text-align:center"><h2 style="font-weight:600">✓ 登录完成</h2>\
<p style="opacity:.7">已捕获授权码,可以关闭此页面回到 app。</p></div>`;

const REFRESH_SKEW_MS = 5 * 60 * 1000;
const ANTHROPIC_CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const ANTHROPIC_TOKEN_URL = "https://platform.claude.com/v1/oauth/token";
const ANTHROPIC_REDIRECT_URI = "http://localhost:53692/callback";
const OPENAI_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const OPENAI_TOKEN_URL = "https://auth.openai.com/oauth/token";
const OPENAI_REDIRECT_URI = "http://localhost:1455/auth/callback";
const ANTHROPIC_ACCOUNT = "claude-oauth_oauth";
const OPENAI_ACCOUNT = "codex-oauth_oauth";

export type OAuthProvider = "claude-oauth" | "codex-oauth";

interface ProviderConfig {
  account: string;
  clientId: string;
  redirectUri: string;
  tokenUrl: string;
  /** Anthropic takes JSON; OpenAI takes form encoding. */
  form: boolean;
}

const PROVIDERS: Record<OAuthProvider, ProviderConfig> = {
  "claude-oauth": {
    account: ANTHROPIC_ACCOUNT,
    clientId: ANTHROPIC_CLIENT_ID,
    redirectUri: ANTHROPIC_REDIRECT_URI,
    tokenUrl: ANTHROPIC_TOKEN_URL,
    form: false,
  },
  "codex-oauth": {
    account: OPENAI_ACCOUNT,
    clientId: OPENAI_CLIENT_ID,
    redirectUri: OPENAI_REDIRECT_URI,
    tokenUrl: OPENAI_TOKEN_URL,
    form: true,
  },
};

function providerConfig(value: unknown): ProviderConfig {
  const config = PROVIDERS[value as OAuthProvider];
  if (!config) throw new Error("oauth_provider_invalid");
  return config;
}

interface StoredOAuthTokens {
  access: string;
  refresh: string;
  expires: number;
  accountId?: string;
}

export interface OAuthAccess {
  access: string;
  accountId?: string;
}

/** Read the ChatGPT account id out of the access token's own JWT payload. */
function openaiAccountId(access: string): string | undefined {
  try {
    const segment = access.split(".")[1];
    if (!segment) return undefined;
    const payload: unknown = JSON.parse(
      Buffer.from(segment, "base64url").toString("utf8"),
    );
    const auth = (payload as Record<string, unknown> | null)?.[
      "https://api.openai.com/auth"
    ] as Record<string, unknown> | undefined;
    const id = auth?.chatgpt_account_id;
    return typeof id === "string" ? id : undefined;
  } catch {
    return undefined;
  }
}

interface OAuthTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}

async function postOAuthToken(
  config: ProviderConfig,
  fields: Record<string, string>,
): Promise<OAuthTokenResponse> {
  const response = await net.fetch(config.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": config.form
        ? "application/x-www-form-urlencoded"
        : "application/json",
    },
    body: config.form
      ? new URLSearchParams(fields).toString()
      : JSON.stringify(fields),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text}`);
  try {
    return JSON.parse(text) as OAuthTokenResponse;
  } catch {
    throw new Error("oauth_token_response_invalid");
  }
}

async function persistTokenResponse(
  provider: OAuthProvider,
  config: ProviderConfig,
  response: OAuthTokenResponse,
  previous: StoredOAuthTokens | null,
): Promise<StoredOAuthTokens> {
  const refresh = response.refresh_token || previous?.refresh;
  if (!refresh) throw new Error("oauth_refresh_token_missing");
  const accountId =
    provider === "codex-oauth"
      ? (openaiAccountId(response.access_token) ?? previous?.accountId)
      : undefined;
  const tokens: StoredOAuthTokens = {
    access: response.access_token,
    refresh,
    expires: Date.now() + response.expires_in * 1000 - REFRESH_SKEW_MS,
    ...(accountId ? { accountId } : {}),
  };
  await writeSecret(config.account, JSON.stringify(tokens));
  return tokens;
}

// Refresh is rare and refresh tokens may rotate, so serialize it: the
// conversation and tutor agents must not refresh the same account at once.
let refreshChain: Promise<unknown> = Promise.resolve();

export async function resolveOAuthAccess(
  provider: OAuthProvider,
): Promise<OAuthAccess> {
  const config = providerConfig(provider);
  const next = refreshChain.then(async (): Promise<OAuthAccess> => {
    const raw = await readSecret(config.account);
    if (raw === null) throw new Error("secret_not_found");
    let tokens: StoredOAuthTokens;
    try {
      tokens = JSON.parse(raw) as StoredOAuthTokens;
    } catch {
      throw new Error("oauth_tokens_invalid");
    }
    if (Date.now() >= tokens.expires) {
      const response = await postOAuthToken(config, {
        grant_type: "refresh_token",
        client_id: config.clientId,
        refresh_token: tokens.refresh,
      });
      tokens = await persistTokenResponse(provider, config, response, tokens);
    }
    return {
      access: tokens.access,
      ...(tokens.accountId ? { accountId: tokens.accountId } : {}),
    };
  });
  refreshChain = next.catch(() => {});
  return next;
}

function htmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** `detail` can come from a callback error parameter, so it is escaped. */
function errorHtml(detail: string): string {
  return `<!doctype html><meta charset=utf-8><title>登录失败</title>\
<body style="font-family:-apple-system,system-ui,sans-serif;display:flex;align-items:center;\
justify-content:center;height:100vh;margin:0;background:#1c1c1e;color:#f2f2f7">\
<div style="text-align:center"><h2 style="font-weight:600">登录未完成</h2>\
<p style="opacity:.7">${htmlEscape(detail)}</p></div>`;
}

interface CallbackResult {
  code: string;
  state: string;
}

/**
 * Bind 127.0.0.1:port and resolve on the first request to `path` that carries
 * code and state. Other paths (favicon and friends) get a 404 and the server
 * keeps waiting; an `error` query parameter rejects.
 */
function listenOnce(
  port: number,
  path: string,
  timeoutSeconds: number,
): Promise<CallbackResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const server = http.createServer((request, response) => {
      const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
      const reply = (status: number, body: string) => {
        response.writeHead(status, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Length": Buffer.byteLength(body),
          Connection: "close",
        });
        response.end(body);
      };
      if (url.pathname !== path) {
        reply(404, "Not found");
        return;
      }
      const error = url.searchParams.get("error");
      if (error) {
        reply(400, errorHtml(error));
        finish(() => reject(new Error(`授权失败:${error}`)));
        return;
      }
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state) {
        reply(400, errorHtml("回调缺少 code 或 state。"));
        finish(() => reject(new Error("OAuth 回调缺少 code 或 state")));
        return;
      }
      reply(200, SUCCESS_HTML);
      finish(() => resolve({ code, state }));
    });

    const timer = setTimeout(() => {
      finish(() => reject(new Error("等待 OAuth 回调超时(可重试登录)")));
    }, timeoutSeconds * 1000);

    function finish(settle: () => void) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // close() waits for the in-flight response to flush before the callback.
      server.close(() => settle());
    }

    server.on("error", (error) => {
      finish(() =>
        reject(
          new Error(
            `无法绑定 OAuth 回调端口 127.0.0.1:${port}(可能被占用):${error.message}`,
          ),
        ),
      );
    });
    server.listen(port, "127.0.0.1");
  });
}

export const oauthCommands = {
  /**
   * Wait once for the browser callback. The renderer starts this before opening
   * the authorization URL, so the listener is bound before the redirect lands.
   */
  oauth_listen: (args: CommandArgs) =>
    listenOnce(
      Number(args.port),
      String(args.path ?? ""),
      Number(args.timeoutSecs ?? 300),
    ),

  oauth_exchange_and_store: async (args: CommandArgs) => {
    const provider = args.provider as OAuthProvider;
    const config = providerConfig(provider);
    const form = (args.form ?? {}) as Record<string, string>;
    // The renderer drives a fixed flow; anything else is rejected rather than
    // exchanged, so this cannot be repurposed into a generic token request.
    if (
      form.grant_type !== "authorization_code" ||
      form.client_id !== config.clientId ||
      form.redirect_uri !== config.redirectUri ||
      !form.code ||
      !form.code_verifier
    ) {
      throw new Error("oauth_exchange_invalid");
    }
    const response = await postOAuthToken(config, form);
    await persistTokenResponse(provider, config, response, null);
  },
};
