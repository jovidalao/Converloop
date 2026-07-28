import { type MaintainerResult, runMaintainer } from "../agents/maintainer";
import { getProvider, loadConfig } from "../config";
import {
  ensureLegacyMasteryLanguageScope,
  normalizeMasteryLanguageScope,
} from "../db/mastery-scope";
import { getTurnCount } from "../db/turns";
import { staticT } from "../i18n";
import { loadMaintainerLearningSnapshot } from "./learning-snapshot";
import { readProfile } from "./profile";

// Single-flight: only one maintenance job may run at a time. If a new trigger arrives while one is running, skip it (it will be picked up next time).
let running = false;
let dirty = false;
let dirtyVersion = 0;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

const EVERY_N_TURNS = 10;
const IDLE_DELAY_MS = 10 * 60 * 1000;

async function runJob(): Promise<MaintainerResult> {
  const scope = await ensureLegacyMasteryLanguageScope();
  const config = loadConfig();
  if (normalizeMasteryLanguageScope(config.targetLanguage) !== scope) {
    return {
      written: false,
      reason: staticT("errors.maintainerLanguageChanged"),
    };
  }
  const provider = await getProvider();
  if (!provider)
    return { written: false, reason: staticT("errors.maintainerNoKey") };

  const currentMd = await readProfile(config);
  const data = await loadMaintainerLearningSnapshot(scope);

  return runMaintainer(provider, {
    nativeLanguage: config.nativeLanguage,
    targetLanguage: config.targetLanguage,
    level: config.level,
    currentMd,
    data,
    beforeWrite: () =>
      normalizeMasteryLanguageScope(loadConfig().targetLanguage) === scope,
  });
}

// Manual trigger (profile page "Refresh profile"). Single-flight.
export async function runMaintainerNow(): Promise<MaintainerResult> {
  if (running)
    return { written: false, reason: staticT("errors.maintainerRunning") };
  running = true;
  const startedDirtyVersion = dirtyVersion;
  try {
    const result = await runJob();
    if (result.written && dirtyVersion === startedDirtyVersion) dirty = false;
    return result;
  } finally {
    running = false;
    if (dirty) scheduleMaintainerIdle();
  }
}

function clearIdleTimer(): void {
  if (!idleTimer) return;
  clearTimeout(idleTimer);
  idleTimer = null;
}

export function scheduleMaintainerIdle(delayMs: number = IDLE_DELAY_MS): void {
  if (!dirty || running) return;
  clearIdleTimer();
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (!dirty || running) return;
    void runMaintainerNow().catch(() => {});
  }, delayMs);
}

export function flushMaintainerSoon(): void {
  if (!dirty || running) return;
  clearIdleTimer();
  void runMaintainerNow().catch(() => {});
}

// Trigger immediately once every N turns; otherwise schedule an idle refresh. Runs in the background; never blocks the hot path; never throws.
export async function maybeRunMaintainer(): Promise<void> {
  dirty = true;
  dirtyVersion++;
  if (running) return;
  const turns = await getTurnCount();
  if (turns > 0 && turns % EVERY_N_TURNS === 0) {
    clearIdleTimer();
    void runMaintainerNow().catch(() => {});
  } else {
    scheduleMaintainerIdle();
  }
}
