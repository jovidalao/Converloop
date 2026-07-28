import { invoke } from "@tauri-apps/api/core";
import type { AppConfig } from "../config";
import { normalizeMasteryLanguageScope } from "../db/mastery-scope";
import { applyPreservedUserSections, learningOnlyProfile } from "./sanity";

// Atomic read/write on the Rust side.
export const readProfileRaw = () => invoke<string | null>("read_profile");

export const writeProfile = (content: string) =>
  invoke<void>("write_profile", { content: learningOnlyProfile(content) });

// Snapshot the current profile before an AI refresh; restore reverts to the snapshot (returns the restored content, or null if there is no backup).
export const snapshotProfile = () => invoke<void>("snapshot_profile");
export const restoreProfile = async () => {
  const restored = await invoke<string | null>("restore_profile");
  if (!restored?.trim()) return restored;
  const safe = learningOnlyProfile(restored);
  await writeProfile(safe);
  return safe;
};

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function defaultProfile(config: AppConfig): string {
  return `# Learner Profile  ·  ${config.nativeLanguage} → ${config.targetLanguage} · ${config.level} · updated ${today()}

## Learning goals
-

## Practice preferences
### Global

### Conversation

### Correction

### Lessons

### Reading help

## Working on
-

## Comfortable with
-

## Avoids / rarely attempts
-

## Recently introduced
-

## Expression gaps
-

`;
}

export function profileTargetLanguageScope(md: string): string | null {
  const header = md
    .split("\n")
    .find((line) => /^#\s+Learner Profile\b/i.test(line.trim()));
  const target = header?.match(/→\s*([^·\n]+?)(?:\s*·|\s*$)/)?.[1]?.trim();
  if (!target) return null;
  return normalizeMasteryLanguageScope(target) || null;
}

/**
 * The Markdown file is the active-language read model, while SQLite retains
 * every language's durable evidence. On a language switch, never expose the
 * previous language's derived sections; preserve only learner-authored goals
 * and practice preferences until the maintainer rebuilds the active projection.
 */
export function profileForConfig(raw: string, config: AppConfig): string {
  const fallback = defaultProfile(config);
  if (!raw.trim()) return fallback;
  const safe = learningOnlyProfile(raw, fallback.split("\n")[0]);
  const currentScope = normalizeMasteryLanguageScope(config.targetLanguage);
  if (profileTargetLanguageScope(safe) === currentScope) return safe;
  return applyPreservedUserSections(safe, fallback);
}

// Read the profile MD; if it does not exist or was accidentally emptied, return the default template (not written to disk — waits for the maintainer agent or the user's first write).
export async function readProfile(config: AppConfig): Promise<string> {
  const raw = await readProfileRaw();
  return profileForConfig(raw ?? "", config);
}

const DEFAULT_CONVERSATION_PROFILE_CHARS = 6000;
const TRIM_MARKER = "[Profile trimmed for prompt budget]";

function clipAtLine(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text.trim();
  const raw = text.slice(0, Math.max(0, maxChars));
  const lastBreak = raw.lastIndexOf("\n");
  return (lastBreak > 120 ? raw.slice(0, lastBreak) : raw).trimEnd();
}

function fitConversationProfileSlice(slice: string, maxChars: number): string {
  if (slice.length <= maxChars) return slice;
  const head = clipAtLine(
    slice,
    Math.max(120, maxChars - TRIM_MARKER.length - 2),
  );
  const joined = `${head}\n\n${TRIM_MARKER}`.trim();
  return joined.length <= maxChars ? joined : clipAtLine(joined, maxChars);
}

// Conversation agents receive learning evidence only. Scoped practice preferences
// are delivered separately and removed from this slice.
export function profileSliceForConversation(
  md: string,
  opts: { maxChars?: number } = {},
): string {
  const maxChars = opts.maxChars ?? DEFAULT_CONVERSATION_PROFILE_CHARS;
  const slice = learningOnlyProfile(md)
    .replace(/^##\s+Practice preferences\s*$[\s\S]*?(?=^##\s+)/m, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return fitConversationProfileSlice(slice, maxChars);
}
