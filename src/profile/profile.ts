import { invoke } from "@tauri-apps/api/core";
import type { AppConfig } from "../config";
import { learningOnlyProfile } from "./sanity";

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

// Read the profile MD; if it does not exist or was accidentally emptied, return the default template (not written to disk — waits for the maintainer agent or the user's first write).
export async function readProfile(config: AppConfig): Promise<string> {
  const raw = await readProfileRaw();
  return raw?.trim()
    ? learningOnlyProfile(raw, defaultProfile(config).split("\n")[0])
    : defaultProfile(config);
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
