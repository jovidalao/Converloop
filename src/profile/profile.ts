import { invoke } from "@tauri-apps/api/core";
import type { AppConfig } from "../config";

// Atomic read/write on the Rust side.
export const readProfileRaw = () => invoke<string | null>("read_profile");

export const writeProfile = (content: string) =>
  invoke<void>("write_profile", { content });

// Snapshot the current profile before an AI refresh; restore reverts to the snapshot (returns the restored content, or null if there is no backup).
export const snapshotProfile = () => invoke<void>("snapshot_profile");
export const restoreProfile = () => invoke<string | null>("restore_profile");

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function defaultProfile(config: AppConfig): string {
  return `# Learner Profile  ·  ${config.nativeLanguage} → ${config.targetLanguage} · ${config.level} · updated ${today()}

## About me
-

## AI preferences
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

## Interests
-

## Recently introduced
-

## Expression gaps
-

## My notes
<!-- User-written section — agents must never modify this -->
`;
}

// Read the profile MD; if it does not exist or was accidentally emptied, return the default template (not written to disk — waits for the maintainer agent or the user's first write).
export async function readProfile(config: AppConfig): Promise<string> {
  const raw = await readProfileRaw();
  return raw?.trim() ? raw : defaultProfile(config);
}

const DEFAULT_CONVERSATION_PROFILE_CHARS = 6000;
const TRIM_MARKER = "[Profile trimmed for prompt budget]";

function clipAtLine(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text.trim();
  const raw = text.slice(0, Math.max(0, maxChars));
  const lastBreak = raw.lastIndexOf("\n");
  return (lastBreak > 120 ? raw.slice(0, lastBreak) : raw).trimEnd();
}

function sectionByTitle(md: string, title: string): string {
  const re = new RegExp(
    `^##\\s+${title}\\s*$[\\s\\S]*?(?=^##\\s+|$(?![\\s\\S]))`,
    "gim",
  );
  const matches = [...md.matchAll(re)];
  return matches[matches.length - 1]?.[0]?.trim() ?? "";
}

function withoutSection(md: string, title: string): string {
  const re = new RegExp(
    `^##\\s+${title}\\s*$[\\s\\S]*?(?=^##\\s+|$(?![\\s\\S]))`,
    "gim",
  );
  return md.replace(re, "").trim();
}

function fitConversationProfileSlice(slice: string, maxChars: number): string {
  if (slice.length <= maxChars) return slice;
  const notes = sectionByTitle(slice, "My notes");
  const notesBudget = notes
    ? Math.min(Math.floor(maxChars * 0.4), Math.max(180, maxChars - 280))
    : 0;
  const clippedNotes = notes ? clipAtLine(notes, notesBudget) : "";
  const separatorBudget = clippedNotes ? 4 : 2;
  const headBudget = Math.max(
    120,
    maxChars - TRIM_MARKER.length - clippedNotes.length - separatorBudget,
  );
  const head = clipAtLine(withoutSection(slice, "My notes"), headBudget);
  const joined = [head, TRIM_MARKER, clippedNotes]
    .filter((part) => part.trim().length > 0)
    .join("\n\n")
    .trim();
  return joined.length <= maxChars ? joined : clipAtLine(joined, maxChars);
}

// Profile slice for the conversation agent: the profile including ## My notes — that is user-authored memory/instructions
// that the conversation must respect. Only placeholder HTML comments are stripped, and pathological length is capped
// so a large profile cannot dominate every hot-path prompt.
export function profileSliceForConversation(
  md: string,
  opts: { maxChars?: number } = {},
): string {
  const maxChars = opts.maxChars ?? DEFAULT_CONVERSATION_PROFILE_CHARS;
  const slice = md
    .replace(/^##\s+AI preferences\s*$[\s\S]*?(?=^##\s+)/m, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return fitConversationProfileSlice(slice, maxChars);
}
