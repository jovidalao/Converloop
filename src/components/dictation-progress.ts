// Bumped to v3 when mastery moved from "correct N times ever + last was correct" to a consecutive-correct
// streak (any mistake resets it to 0), and the mastery key began preserving apostrophes to match the
// grader. Both change what the stored counts mean, so a new key starts everyone clean rather than
// carrying numbers that no longer line up. (v2 was the earlier move to stable content keys.)
export const DICTATION_PROGRESS_KEY = "dictation-review:progress:v3";

// How many correct transcriptions IN A ROW retire a line from the training queue. Listening is not "heard
// it once"; one correct attempt is luck as often as skill, so a line stays in rotation until answered
// correctly this many times consecutively — and any later mistake resets the streak, bringing it back.
export const DICTATION_MASTERY_THRESHOLD = 2;

export type DictationPromptMode = "audio" | "meaning";

export interface DictationAttemptStats {
  correctCount: number;
  incorrectCount: number;
  // Correct answers in an unbroken run. Mastery keys off this (not cumulative correctCount), so any
  // mistake resets it to 0 and a previously-retired line must be re-proven from clean.
  consecutiveCorrect: number;
  updatedAt: number;
}

export interface DictationProgress {
  version: 1;
  attempts: Record<
    string,
    Partial<Record<DictationPromptMode, DictationAttemptStats>>
  >;
  cursors: Record<string, Partial<Record<DictationPromptMode, string>>>;
}

export function createEmptyDictationProgress(): DictationProgress {
  return { version: 1, attempts: {}, cursors: {} };
}

// Stable mastery key for a sentence: lowercased, whitespace-collapsed, punctuation-insensitive content.
// Keyed by what was said, not which message instance said it — so the same sentence in two conversations
// (or after a regenerate that changes the turn id) is one unit, and duplicates never re-drill. Mirrors
// the grader's leniency (dictation-diff): apostrophes are kept (curly normalized to straight) so the
// homophones the drill distinguishes — it's/its, you're/your — don't collapse into one shared record;
// all other punctuation is dropped because it isn't part of "the same line".
export function dictationMasteryKey(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFC")
    .replace(/['‘’]/g, "'")
    .split(/\s+/)
    .map((token) =>
      token.replace(/[^\p{L}\p{N}']/gu, "").replace(/^'+|'+$/g, ""),
    )
    .filter(Boolean)
    .join(" ");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseDictationProgress(raw: string | null): DictationProgress {
  if (!raw) return createEmptyDictationProgress();
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.version !== 1) {
      return createEmptyDictationProgress();
    }
    return {
      version: 1,
      attempts: isRecord(value.attempts)
        ? (value.attempts as DictationProgress["attempts"])
        : {},
      cursors: isRecord(value.cursors)
        ? (value.cursors as DictationProgress["cursors"])
        : {},
    };
  } catch {
    return createEmptyDictationProgress();
  }
}

export function selectionKey(conversationIds: string[]): string {
  return JSON.stringify([...new Set(conversationIds)].sort());
}

export function getDictationCursor(
  progress: DictationProgress,
  key: string,
  mode: DictationPromptMode,
): string | null {
  return progress.cursors[key]?.[mode] ?? null;
}

export function setDictationCursor(
  progress: DictationProgress,
  key: string,
  mode: DictationPromptMode,
  itemId: string | null,
): DictationProgress {
  const current = progress.cursors[key]?.[mode] ?? null;
  if (current === itemId) return progress;

  const modes = { ...progress.cursors[key] };
  if (itemId) modes[mode] = itemId;
  else delete modes[mode];

  const cursors = { ...progress.cursors };
  if (Object.keys(modes).length > 0) cursors[key] = modes;
  else delete cursors[key];
  return { ...progress, cursors };
}

// Record one attempt against a sentence's content key (see dictationMasteryKey).
export function recordDictationAttempt(
  progress: DictationProgress,
  masteryKey: string,
  mode: DictationPromptMode,
  correct: boolean,
  updatedAt = Date.now(),
): DictationProgress {
  const previous = progress.attempts[masteryKey]?.[mode];
  const stats: DictationAttemptStats = {
    correctCount: (previous?.correctCount ?? 0) + (correct ? 1 : 0),
    incorrectCount: (previous?.incorrectCount ?? 0) + (correct ? 0 : 1),
    consecutiveCorrect: correct ? (previous?.consecutiveCorrect ?? 0) + 1 : 0,
    updatedAt,
  };
  return {
    ...progress,
    attempts: {
      ...progress.attempts,
      [masteryKey]: {
        ...progress.attempts[masteryKey],
        [mode]: stats,
      },
    },
  };
}

// Mastered = answered correctly DICTATION_MASTERY_THRESHOLD times in a row. Keying off the streak (rather
// than cumulative correctCount) is what makes a single mistake resurface a previously-retired line: the
// mistake drops consecutiveCorrect to 0, so the line must be re-proven from clean, not recovered by one
// lucky redo.
export function isDictationMastered(
  progress: DictationProgress,
  masteryKey: string,
  mode: DictationPromptMode,
): boolean {
  const stats = progress.attempts[masteryKey]?.[mode];
  if (!stats) return false;
  return stats.consecutiveCorrect >= DICTATION_MASTERY_THRESHOLD;
}

// Wipe mastery for the given content keys in one mode — backs "Practice all again" so a finished queue
// is never a dead end. Other modes' progress is left untouched.
export function resetDictationMastery(
  progress: DictationProgress,
  masteryKeys: string[],
  mode: DictationPromptMode,
): DictationProgress {
  const keys = new Set(masteryKeys);
  let changed = false;
  const attempts: DictationProgress["attempts"] = {};
  for (const [key, modes] of Object.entries(progress.attempts)) {
    if (!keys.has(key) || !modes[mode]) {
      attempts[key] = modes;
      continue;
    }
    changed = true;
    const { [mode]: _dropped, ...rest } = modes;
    if (Object.keys(rest).length > 0) attempts[key] = rest;
  }
  return changed ? { ...progress, attempts } : progress;
}

// Walk the queue from the current line in `delta` direction, returning the next line whose content key
// is not yet mastered in this mode. `masteryKey` falls back to `id` for callers without content keys.
export function findNextUnmasteredItem<
  T extends { id: string; masteryKey?: string },
>(
  items: T[],
  currentId: string | null,
  progress: DictationProgress,
  mode: DictationPromptMode,
  delta: -1 | 1,
): T | null {
  if (items.length === 0) return null;
  const currentIndex = items.findIndex((item) => item.id === currentId);
  const start = currentIndex >= 0 ? currentIndex : delta > 0 ? -1 : 0;
  for (let step = 1; step <= items.length; step++) {
    const index = (start + delta * step + items.length) % items.length;
    const item = items[index];
    if (!isDictationMastered(progress, item.masteryKey ?? item.id, mode))
      return item;
  }
  return null;
}
