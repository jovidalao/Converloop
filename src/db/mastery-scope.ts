import { and, eq } from "drizzle-orm";
import { loadConfig } from "../config";
import { languageToBcp47 } from "../lib/language";
import { db } from "./client";
import { conversation, masteryEvent, masteryItem } from "./schema";

/**
 * Canonical code-owned target-language scope. Known languages use their BCP-47
 * base tag; a future/custom language still gets a deterministic normalized
 * scope instead of collapsing into the empty legacy sentinel.
 */
export function normalizeMasteryLanguageScope(language: string): string {
  const trimmed = language.trim();
  if (/^(traditional chinese|繁體中文|繁体中文|zh-hant)$/i.test(trimmed))
    return "zh-hant";
  if (/^(cantonese|粵語|粤语|yue)$/i.test(trimmed)) return "yue";
  const known = languageToBcp47(trimmed);
  if (known || !trimmed) return known;

  const lower = trimmed.toLocaleLowerCase("en-US");
  // Already-normalized standard/private-use tags must be idempotent: these are
  // read back from conversation/mastery rows and inherited by derived sessions.
  if (/^(?:[a-z]{2,3}(?:-[a-z0-9]{2,8})*|x(?:-[a-z0-9]{1,8})+)$/.test(lower)) {
    return lower;
  }
  const readable = lower
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 8)
    .replace(/-+$/g, "");
  // Stable FNV-1a suffix keeps truncated/custom labels distinct. `x-...` is a
  // valid private-use BCP-47 form and cannot collide with known base tags.
  let hash = 0x811c9dc5;
  for (const character of lower) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `x-${readable || "language"}-${hash.toString(36).slice(0, 8)}`;
}

export function currentMasteryLanguageScope(): string {
  const scope = normalizeMasteryLanguageScope(loadConfig().targetLanguage);
  // AppConfig requires a target language, but keep the DB invariant explicit.
  if (!scope) throw new Error("A target language is required for mastery data");
  return scope;
}

let legacyClaim: Promise<void> | null = null;
let masteryLanguageBootstrap: Promise<void> | null = null;

/** Register the boot-time settings restore before first paint can time out. */
export function registerMasteryLanguageBootstrap(
  bootstrap: Promise<void>,
): void {
  masteryLanguageBootstrap = bootstrap;
}

async function waitForMasteryLanguageBootstrap(): Promise<void> {
  if (!masteryLanguageBootstrap) return;
  try {
    await masteryLanguageBootstrap;
  } catch {
    // The concrete DB claim below reports any actionable failure to callers.
  }
}

/**
 * Low-level boot claim. Callers may pass a display language ("English"); this
 * function always writes the same normalized scope used by every query ("en").
 */
export function claimLegacyMasteryLanguageScope(
  language: string,
): Promise<void> {
  const scope = normalizeMasteryLanguageScope(language);
  if (!scope) {
    return Promise.reject(
      new Error("A target language is required for mastery data"),
    );
  }
  if (!legacyClaim) {
    legacyClaim = (async () => {
      await db
        .update(masteryItem)
        .set({ targetLanguage: scope })
        .where(eq(masteryItem.targetLanguage, ""));
      await db
        .update(masteryEvent)
        .set({ targetLanguage: scope })
        .where(eq(masteryEvent.targetLanguage, ""));
      await db
        .update(conversation)
        .set({ targetLanguage: scope })
        .where(eq(conversation.targetLanguage, ""));
    })().catch((error) => {
      legacyClaim = null;
      throw error;
    });
  }
  return legacyClaim;
}

/**
 * Migration v60 leaves rows unassigned only when the SQLite settings mirror
 * could not reveal the then-current target language. The first mastery access
 * claims those rows exactly once for the live target language. The empty
 * sentinel is never queried as ordinary learning data and is never copied.
 */
export async function ensureLegacyMasteryLanguageScope(
  requestedScope?: string,
): Promise<string> {
  // First paint may stop waiting after one second, but mastery reads/writes do
  // not: they wait for restored localStorage to establish the authoritative
  // legacy language before attempting their own (normally no-op) claim.
  await waitForMasteryLanguageBootstrap();
  // Do not evaluate the implicit current scope until after that wait: a slow
  // settings restore may have changed localStorage from its fallback value.
  const scope = requestedScope
    ? normalizeMasteryLanguageScope(requestedScope)
    : currentMasteryLanguageScope();
  await claimLegacyMasteryLanguageScope(scope);
  return scope;
}

/**
 * Assign conversation rows introduced by v61 (or restored from an older
 * backup) to one normalized language exactly once via their empty sentinel.
 * Unlike the boot claim, this idempotent update is intentionally repeatable so
 * a later portable restore cannot leave newly inserted legacy rows unscoped.
 */
export async function ensureLegacyConversationLanguageScope(
  requestedScope?: string,
): Promise<string> {
  const normalized = await ensureLegacyMasteryLanguageScope(requestedScope);
  if (!normalized) {
    throw new Error("A target language is required for conversations");
  }
  await db
    .update(conversation)
    .set({ targetLanguage: normalized })
    .where(eq(conversation.targetLanguage, ""));
  return normalized;
}

export function masteryItemInScope(scope: string) {
  return eq(masteryItem.targetLanguage, scope);
}

export function masteryEventInScope(scope: string) {
  return eq(masteryEvent.targetLanguage, scope);
}

export function masteryItemKeyInScope(scope: string, key: string) {
  return and(masteryItemInScope(scope), eq(masteryItem.key, key))!;
}

export function masteryEventKeyInScope(scope: string, key: string) {
  return and(masteryEventInScope(scope), eq(masteryEvent.key, key))!;
}

export function masteryItemEventJoin() {
  return and(
    eq(masteryEvent.targetLanguage, masteryItem.targetLanguage),
    eq(masteryEvent.key, masteryItem.key),
  )!;
}
