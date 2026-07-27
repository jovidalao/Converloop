import { playbackSentenceKey } from "./playback-sentence-filter";

const STORAGE_KEY = "lang-agent.playback-sentence-exclusions:v1";
export const SENTENCE_EXCLUSIONS_CHANGED_EVENT =
  "converloop:sentence-exclusions-changed";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function parseSentenceExclusionKeys(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const value: unknown = JSON.parse(raw);
    if (
      !value ||
      typeof value !== "object" ||
      !("version" in value) ||
      value.version !== 1 ||
      !("keys" in value) ||
      !Array.isArray(value.keys)
    )
      return new Set();
    return new Set(
      value.keys
        .slice(0, 5000)
        .filter(
          (key): key is string =>
            typeof key === "string" && /^playback:v1:[0-9a-z]+$/.test(key),
        ),
    );
  } catch {
    return new Set();
  }
}

export function serializeSentenceExclusionKeys(
  keys: ReadonlySet<string>,
): string {
  return JSON.stringify({ version: 1, keys: [...keys].sort() });
}

export function loadSentenceExclusionKeys(
  storage: StorageLike | null = defaultStorage(),
): Set<string> {
  if (!storage) return new Set();
  try {
    return parseSentenceExclusionKeys(storage.getItem(STORAGE_KEY));
  } catch {
    return new Set();
  }
}

function persistSentenceExclusionKeys(
  keys: ReadonlySet<string>,
  storage: StorageLike | null,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, serializeSentenceExclusionKeys(keys));
    return true;
  } catch {
    return false;
  }
}

function announceChange(): void {
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(SENTENCE_EXCLUSIONS_CHANGED_EVENT));
}

export function excludePlaybackSentence(
  text: string,
  storage: StorageLike | null = defaultStorage(),
): Set<string> {
  const keys = loadSentenceExclusionKeys(storage);
  keys.add(playbackSentenceKey(text));
  if (persistSentenceExclusionKeys(keys, storage)) announceChange();
  return keys;
}

export function clearPlaybackSentenceExclusions(
  storage: StorageLike | null = defaultStorage(),
): Set<string> {
  const keys = new Set<string>();
  if (persistSentenceExclusionKeys(keys, storage)) announceChange();
  return keys;
}

export function subscribeSentenceExclusions(
  listener: (keys: Set<string>) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const refresh = () => listener(loadSentenceExclusionKeys());
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) refresh();
  };
  window.addEventListener(SENTENCE_EXCLUSIONS_CHANGED_EVENT, refresh);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(SENTENCE_EXCLUSIONS_CHANGED_EVENT, refresh);
    window.removeEventListener("storage", onStorage);
  };
}
