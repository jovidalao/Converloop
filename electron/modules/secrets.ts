import { AsyncEntry } from "@napi-rs/keyring";
import type { CommandArgs } from "../ipc";
import { deleteLegacySecret, readLegacySecret } from "./legacy-secrets";

// BYOK credentials in the operating-system credential vault: macOS Keychain,
// Windows Credential Manager, or Secret Service on Linux.
//
// @napi-rs/keyring wraps the same Rust `keyring` crate the previous build used,
// with the same service name, so existing credentials are read
// back unchanged rather than having to be re-entered.
//
// The renderer may set or delete a credential and ask whether one exists, but it
// can never read a stored secret back out: only this process resolves values, and
// only into an outbound request header.

// Keep the original service identifier: changing it would strand credentials
// already in a user's OS vault.
const SERVICE = "lang-agent";

const VALID_ACCOUNTS = new Set([
  "openai_api_key",
  "gemini_api_key",
  "anthropic_api_key",
  "deepseek_api_key",
  "openrouter_api_key",
  "xai_api_key",
  "mistral_api_key",
  "qwen_api_key",
  "moonshot_api_key",
  "glm_api_key",
  "minimax_api_key",
  "minimax-plan_api_key",
  "claude-oauth_oauth",
  "codex-oauth_oauth",
  "soniox_stt_api_key",
  "stt_api_key",
  "mimo_tts_api_key",
]);

function validateAccount(account: string): void {
  // The account is never echoed back: an invalid one is a programming error, and
  // reflecting it would put caller-controlled text into an error string.
  if (!VALID_ACCOUNTS.has(account)) throw new Error("secret_account_invalid");
}

// Process-lifetime cache. The OS vault stays the durable source of truth; this
// stops every status badge and concurrent agent from re-asking the Keychain for
// the same present or absent credential. `null` records a known-absent account.
const cache = new Map<string, string | null>();
// Serializes vault reads so a cold start does not fire several Keychain prompts
// for the same account at once.
let readChain: Promise<unknown> = Promise.resolve();

function entryFor(account: string): AsyncEntry {
  try {
    return new AsyncEntry(SERVICE, account);
  } catch {
    throw new Error("secret_os_store_unavailable");
  }
}

async function vaultGet(account: string): Promise<string | null> {
  try {
    return (await entryFor(account).getPassword()) ?? null;
  } catch {
    throw new Error("secret_os_store_unavailable");
  }
}

async function vaultSet(account: string, secret: string): Promise<void> {
  try {
    await entryFor(account).setPassword(secret);
  } catch {
    throw new Error("secret_os_store_unavailable");
  }
}

async function vaultDelete(account: string): Promise<void> {
  try {
    await entryFor(account).deleteCredential();
  } catch {
    // A missing credential is not a failure; delete stays idempotent.
  }
}

/**
 * Read from the vault, falling back once to the retired encrypted-file store and
 * migrating what it finds. The recoverable legacy copy is only removed after the
 * OS vault confirms the value was stored.
 */
async function readFromStores(account: string): Promise<string | null> {
  const stored = await vaultGet(account);
  if (stored !== null) {
    // Clean up a duplicate left by an interrupted earlier migration.
    await deleteLegacySecret(account);
    return stored;
  }
  const legacy = await readLegacySecret(account);
  if (legacy === null) return null;
  await vaultSet(account, legacy);
  await deleteLegacySecret(account);
  return legacy;
}

export async function readSecret(account: string): Promise<string | null> {
  validateAccount(account);
  const hit = cache.get(account);
  if (hit !== undefined) return hit;

  const next = readChain.then(async () => {
    // Re-check: a queued caller may have populated the cache while waiting.
    const cached = cache.get(account);
    if (cached !== undefined) return cached;
    const secret = await readFromStores(account);
    cache.set(account, secret);
    return secret;
  });
  // Keep the chain alive after a failure; only this caller sees the rejection.
  readChain = next.catch(() => {});
  return next;
}

export async function writeSecret(
  account: string,
  secret: string,
): Promise<void> {
  validateAccount(account);
  await vaultSet(account, secret);
  // A cleanup failure must not make the caller retry and write elsewhere: the
  // successful vault write is authoritative.
  await deleteLegacySecret(account);
  cache.set(account, secret);
}

export const secretsCommands = {
  set_secret: async (args: CommandArgs) => {
    await writeSecret(String(args.account ?? ""), String(args.secret ?? ""));
  },

  credential_exists: async (args: CommandArgs) =>
    (await readSecret(String(args.account ?? ""))) !== null,

  delete_secret: async (args: CommandArgs) => {
    const account = String(args.account ?? "");
    validateAccount(account);
    await vaultDelete(account);
    await deleteLegacySecret(account);
    cache.set(account, null);
  },
};
