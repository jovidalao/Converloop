import { db } from "./client";
import { getDictationPracticeDays } from "./dictation-practice-log";
import { turn } from "./schema";

// Read-only learning-achievements stats for the practice-stats card. Pure helpers
// (localDayNumber / computeStreaks) are unit-tested; getLearningStats just wires
// them to the DB. Aggregation is done in JS over a thin column projection — the
// row counts here (turns, mastery items) are small enough that this stays cheap
// and avoids SQLite date-bucketing quirks.

// Integer index of the local calendar day a timestamp falls on. Built from the
// local Y/M/D via Date.UTC so the value is monotonic and DST-safe: consecutive
// calendar days always differ by exactly 1.
export function localDayNumber(ts: number): number {
  const d = new Date(ts);
  return Math.floor(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000,
  );
}

// Current + longest consecutive-day streaks from a set of active day numbers.
// The current streak stays "alive" if the most recent practice was today or
// yesterday; a two-day gap resets it to 0 (Duolingo semantics).
export function computeStreaks(
  days: Iterable<number>,
  today: number,
): { current: number; longest: number } {
  const set = new Set(days);
  if (set.size === 0) return { current: 0, longest: 0 };

  const sorted = [...set].sort((a, b) => a - b);
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    run = sorted[i] === sorted[i - 1] + 1 ? run + 1 : 1;
    if (run > longest) longest = run;
  }

  let cursor = set.has(today) ? today : set.has(today - 1) ? today - 1 : null;
  let current = 0;
  while (cursor !== null && set.has(cursor)) {
    current++;
    cursor--;
  }

  return { current, longest };
}

export function isCountablePracticeTurn(input: {
  userInput: string;
  displayText: string | null;
  excludeFromContext: number;
  copiedFromTurnId?: string | null;
}): boolean {
  if (input.excludeFromContext) return false;
  if (input.displayText) return false;
  if (input.copiedFromTurnId) return false;
  return input.userInput.trim().length > 0;
}

export interface LearningStats {
  totalSentences: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  /** localDayNumber → sentences practiced that day. */
  dayCounts: Map<number, number>;
}

export async function getLearningStats(): Promise<LearningStats> {
  const today = localDayNumber(Date.now());

  const turns = (
    await db
      .select({
        createdAt: turn.createdAt,
        userInput: turn.userInput,
        displayText: turn.displayText,
        excludeFromContext: turn.excludeFromContext,
        copiedFromTurnId: turn.copiedFromTurnId,
      })
      .from(turn)
  ).filter(isCountablePracticeTurn);
  const dayCounts = new Map<number, number>();
  for (const row of turns) {
    const day = localDayNumber(row.createdAt);
    dayCounts.set(day, (dayCounts.get(day) ?? 0) + 1);
  }
  // Fold in replay-review practice (which creates no chat turns) so it counts toward streak and trend.
  for (const [day, count] of await getDictationPracticeDays()) {
    dayCounts.set(day, (dayCounts.get(day) ?? 0) + count);
  }
  const totalSentences = [...dayCounts.values()].reduce((a, b) => a + b, 0);
  const { current, longest } = computeStreaks(dayCounts.keys(), today);

  return {
    totalSentences,
    activeDays: dayCounts.size,
    currentStreak: current,
    longestStreak: longest,
    dayCounts,
  };
}
