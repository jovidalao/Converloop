// Anthropic Claude Pro/Max subscription login ("Claude Code"-style OAuth, authorization code + PKCE).
// Constants verified against openclaw (src/llm/utils/oauth/anthropic.ts). The access token obtained after login looks like
// sk-ant-oat01-…; see the oauth branch in providers/anthropic.ts for usage (Bearer + beta header + identity system block).
//
// Rust performs token exchange/refresh and stores the result directly in the
// OS vault; this module never receives access or refresh tokens.

import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { generatePkce, randomState } from "./pkce";

const CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const AUTHORIZE_URL = "https://claude.ai/oauth/authorize";
const CALLBACK_PORT = 53692;
const CALLBACK_PATH = "/callback";
const REDIRECT_URI = `http://localhost:${CALLBACK_PORT}${CALLBACK_PATH}`;
const SCOPES =
  "org:create_api_key user:profile user:inference user:sessions:claude_code user:mcp_servers user:file_upload";
const CALLBACK_TIMEOUT_SECS = 300;

function buildAuthorizeUrl(challenge: string, state: string): string {
  const params = new URLSearchParams({
    code: "true",
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

// Ask the native layer to validate this fixed provider flow, exchange the code,
// and persist the resulting tokens without returning them to JavaScript.
async function exchangeAndStore(form: Record<string, string>): Promise<void> {
  await invoke("oauth_exchange_and_store", {
    provider: "claude-oauth",
    form,
  });
}

/**
 * Full authorization code + PKCE login flow: generate PKCE → start listening on the Rust side for a 127.0.0.1:53692 callback
 * → open browser → capture code/state → let Rust exchange and store tokens.
 */
export async function loginAnthropic(): Promise<void> {
  const { verifier, challenge } = await generatePkce();
  const state = randomState();

  // Register the listener before opening the browser: avoids the edge case where the redirect arrives before the listener is ready. invoke begins binding the port immediately.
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
    state: result.state,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });
}
