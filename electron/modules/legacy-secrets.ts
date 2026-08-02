import { execFileSync } from "node:child_process";
import { createDecipheriv, createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { appConfigDir } from "../paths";

// Read-only support for the retired, device-bound `secrets.json` store that
// predates the OS credential vault. It exists so a user upgrading from an old
// build keeps their API keys instead of re-entering them; secrets.ts migrates
// each value into the vault on first read and then deletes it here.
//
// Every failure path returns null. A credential that cannot be recovered is a
// prompt to re-enter a key, never a reason to fail the caller.

const KEY_FILE = "secret.key";
const STORE_FILE = "secrets.json";
const NONCE_LENGTH = 24;
const TAG_LENGTH = 16;

function storePath(): string {
  return path.join(appConfigDir(), STORE_FILE);
}

function readStore(): Record<string, string> | null {
  try {
    const json = fs.readFileSync(storePath(), "utf8");
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null) return null;
    return parsed as Record<string, string>;
  } catch {
    return null;
  }
}

/**
 * Reproduces the Rust `machine-uid` crate's per-platform identifier. The derived
 * key depends on it, so a mismatch simply fails decryption and the credential is
 * treated as unrecoverable.
 */
function machineId(): string {
  try {
    if (process.platform === "darwin") {
      const output = execFileSync(
        "ioreg",
        ["-rd1", "-c", "IOPlatformExpertDevice"],
        { encoding: "utf8" },
      );
      return /"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(output)?.[1] ?? "";
    }
    if (process.platform === "win32") {
      const output = execFileSync(
        "reg",
        [
          "QUERY",
          "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography",
          "/v",
          "MachineGuid",
        ],
        { encoding: "utf8" },
      );
      return /MachineGuid\s+REG_SZ\s+(\S+)/.exec(output)?.[1] ?? "";
    }
    for (const file of ["/var/lib/dbus/machine-id", "/etc/machine-id"]) {
      if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").trim();
    }
    return "";
  } catch {
    // machine-uid returns an empty id on failure too, and the Rust code passed
    // that straight into the digest, so an unavailable id is not fatal here.
    return "";
  }
}

const ROUNDS = 10;

function rotate(value: number, bits: number): number {
  return ((value << bits) | (value >>> (32 - bits))) >>> 0;
}

function quarterRound(
  x: Uint32Array,
  a: number,
  b: number,
  c: number,
  d: number,
): void {
  x[a] = (x[a] + x[b]) >>> 0;
  x[d] = rotate(x[d] ^ x[a], 16);
  x[c] = (x[c] + x[d]) >>> 0;
  x[b] = rotate(x[b] ^ x[c], 12);
  x[a] = (x[a] + x[b]) >>> 0;
  x[d] = rotate(x[d] ^ x[a], 8);
  x[c] = (x[c] + x[d]) >>> 0;
  x[b] = rotate(x[b] ^ x[c], 7);
}

/**
 * HChaCha20 (draft-irtf-cfrg-xchacha): the ChaCha20 core over a 16-byte nonce,
 * without the final feed-forward addition, keeping the first and last four words.
 * XChaCha20-Poly1305 is exactly this subkey plus ChaCha20-Poly1305 over a nonce
 * of four zero bytes and the remaining eight nonce bytes — which is how Node's
 * built-in `chacha20-poly1305` can decrypt what the Rust XChaCha20 wrote.
 */
export function hchacha20(key: Buffer, nonce: Buffer): Buffer {
  const state = new Uint32Array(16);
  // "expand 32-byte k"
  state[0] = 0x61707865;
  state[1] = 0x3320646e;
  state[2] = 0x79622d32;
  state[3] = 0x6b206574;
  for (let i = 0; i < 8; i += 1) state[4 + i] = key.readUInt32LE(i * 4);
  for (let i = 0; i < 4; i += 1) state[12 + i] = nonce.readUInt32LE(i * 4);

  for (let round = 0; round < ROUNDS; round += 1) {
    quarterRound(state, 0, 4, 8, 12);
    quarterRound(state, 1, 5, 9, 13);
    quarterRound(state, 2, 6, 10, 14);
    quarterRound(state, 3, 7, 11, 15);
    quarterRound(state, 0, 5, 10, 15);
    quarterRound(state, 1, 6, 11, 12);
    quarterRound(state, 2, 7, 8, 13);
    quarterRound(state, 3, 4, 9, 14);
  }

  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i += 1) out.writeUInt32LE(state[i], i * 4);
  for (let i = 0; i < 4; i += 1) out.writeUInt32LE(state[12 + i], 16 + i * 4);
  return out;
}

export function xchacha20Poly1305Decrypt(
  key: Buffer,
  nonce: Buffer,
  ciphertext: Buffer,
  tag: Buffer,
): Buffer {
  const subkey = hchacha20(key, nonce.subarray(0, 16));
  const innerNonce = Buffer.concat([Buffer.alloc(4), nonce.subarray(16, 24)]);
  const decipher = createDecipheriv("chacha20-poly1305", subkey, innerNonce, {
    authTagLength: TAG_LENGTH,
  });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function derivedKey(): Buffer | null {
  try {
    const keyFile = fs.readFileSync(path.join(appConfigDir(), KEY_FILE));
    if (keyFile.length !== 32) return null;
    return createHash("sha256")
      .update(keyFile)
      .update(Buffer.from(machineId(), "utf8"))
      .update(Buffer.from("lang-agent-secrets-v1", "utf8"))
      .digest();
  } catch {
    return null;
  }
}

export async function readLegacySecret(
  account: string,
): Promise<string | null> {
  const store = readStore();
  const encoded = store?.[account];
  if (typeof encoded !== "string") return null;
  const key = derivedKey();
  if (!key) return null;
  try {
    const blob = Buffer.from(encoded, "base64");
    if (blob.length <= NONCE_LENGTH + TAG_LENGTH) return null;
    const nonce = blob.subarray(0, NONCE_LENGTH);
    const body = blob.subarray(NONCE_LENGTH);
    const ciphertext = body.subarray(0, body.length - TAG_LENGTH);
    const tag = body.subarray(body.length - TAG_LENGTH);
    return xchacha20Poly1305Decrypt(key, nonce, ciphertext, tag).toString(
      "utf8",
    );
  } catch {
    return null;
  }
}

export async function deleteLegacySecret(account: string): Promise<void> {
  const store = readStore();
  if (!store || !(account in store)) return;
  delete store[account];
  try {
    if (Object.keys(store).length === 0) {
      fs.rmSync(storePath(), { force: true });
      // The keyfile has no use once every legacy credential has migrated.
      fs.rmSync(path.join(appConfigDir(), KEY_FILE), { force: true });
      return;
    }
    fs.writeFileSync(storePath(), JSON.stringify(store, null, 2), {
      mode: 0o600,
    });
  } catch {
    // Leaving a stale entry behind is harmless: the vault copy already wins.
  }
}
