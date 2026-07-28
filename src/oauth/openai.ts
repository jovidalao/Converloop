// OpenAI Codex ("Sign in with ChatGPT") subscription login: authorization code + PKCE. Constants verified against openclaw
// (extensions/openai/openai-chatgpt-oauth-flow.runtime.ts). The access token obtained after login is a JWT;
// see providers/openai-responses.ts for usage (Responses API @ chatgpt.com/backend-api/codex).
//
// Rust performs the form-encoded token exchange and stores the result directly
// in the OS vault; this module never receives access or refresh tokens.

import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { generatePkce, randomState } from "./pkce";

const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const AUTHORIZE_URL = "https://auth.openai.com/oauth/authorize";
const CALLBACK_PORT = 1455;
const CALLBACK_PATH = "/auth/callback";
const REDIRECT_URI = `http://localhost:${CALLBACK_PORT}${CALLBACK_PATH}`;
const SCOPE = "openid profile email offline_access";
// Aligned with the official Codex CLI so the ChatGPT backend recognizes the request as a Codex client.
const ORIGINATOR = "codex_cli_rs";
const CALLBACK_TIMEOUT_SECS = 300;

function buildAuthorizeUrl(challenge: string, state: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: SCOPE,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    codex_cli_simplified_flow: "true",
    originator: ORIGINATOR,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

// Ask the native layer to perform the form-encoded exchange, extract the
// account id, and persist everything without returning tokens to JavaScript.
async function exchangeAndStore(form: Record<string, string>): Promise<void> {
  await invoke("oauth_exchange_and_store", {
    provider: "codex-oauth",
    form,
  });
}

/** Full authorization code + PKCE login; Rust exchanges and stores tokens. */
export async function loginOpenAICodex(): Promise<void> {
  const { verifier, challenge } = await generatePkce();
  const state = randomState();

  const callback = invoke<{ code: string; state: string }>("oauth_listen", {
    port: CALLBACK_PORT,
    path: CALLBACK_PATH,
    timeoutSecs: CALLBACK_TIMEOUT_SECS,
  });
  await openUrl(buildAuthorizeUrl(challenge, state));
  const result = await callback;

  if (result.state !== state) {
    throw new Error(
      "OAuth state mismatch; possible security risk — please log in again.",
    );
  }
  await exchangeAndStore({
    grant_type: "authorization_code",
    client_id: CLIENT_ID,
    code: result.code,
    code_verifier: verifier,
    redirect_uri: REDIRECT_URI,
  });
}
