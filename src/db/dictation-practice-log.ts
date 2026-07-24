import { getAppState, setAppState } from "./app-state";
import { localDayNumber } from "./learning-stats";

// Replay-review practice doesn't create chat turns, so getLearningStats (which counts turns) would
// never see it — practicing dictation wouldn't move the streak. This is a tiny per-day tally of review
// attempts, stored in app_state so it travels with backups, that getLearningStats folds into its day
// counts. Keyed by local day number → attempts that day.

const KEY = "dictation-review:practice-log:v1";

interface PracticeLog {
  version: 1;
  days: Record<string, number>;
}

async function load(): Promise<PracticeLog> {
  try {
    const raw = await getAppState(KEY);
    if (!raw) return { version: 1, days: {} };
    const parsed = JSON.parse(raw) as Partial<PracticeLog>;
    const days =
      parsed.days && typeof parsed.days === "object"
        ? (parsed.days as Record<string, number>)
        : {};
    return { version: 1, days };
  } catch {
    return { version: 1, days: {} };
  }
}

// Count one practised line on the day of `ts`. Fire-and-forget; a missing DB just drops the rep.
export async function recordDictationPractice(ts = Date.now()): Promise<void> {
  const day = String(localDayNumber(ts));
  try {
    const log = await load();
    log.days[day] = (log.days[day] ?? 0) + 1;
    await setAppState(KEY, JSON.stringify(log));
  } catch {
    // No DB (plain-browser dev) — the stat simply won't include this rep.
  }
}

// Local day number → review attempts that day, for getLearningStats to merge.
export async function getDictationPracticeDays(): Promise<Map<number, number>> {
  const log = await load();
  const out = new Map<number, number>();
  for (const [day, count] of Object.entries(log.days)) {
    const n = Number(day);
    if (Number.isFinite(n) && count > 0) out.set(n, count);
  }
  return out;
}
