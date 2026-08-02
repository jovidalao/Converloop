import fs from "node:fs";
import path from "node:path";
import { app } from "electron";

// Earlier desktop builds stored everything (SQLite, learner-profile.md,
// downloaded STT models, persona memories) in an app config directory named by
// `<appData>/<bundle identifier>` on macOS, Windows and Linux alike. Electron's
// default userData is `<appData>/<productName>` instead, so it is repointed at
// the old identifier directory: an existing install keeps its learning data, and
// the SQLite settings mirror can restore the localStorage config that does not
// survive the webview change.
const LEGACY_BUNDLE_IDENTIFIER = "com.langagent.app";
let activeConfigDir: string | null = null;

export function appConfigDir(): string {
  return (
    activeConfigDir ??
    path.join(app.getPath("appData"), LEGACY_BUNDLE_IDENTIFIER)
  );
}

/** Must run before the `ready` event, while Electron's paths are still mutable. */
export function adoptLegacyConfigDir(): void {
  // Electron's standard switch is useful for isolated development, automation,
  // and support diagnostics. Normal launches have no switch and continue using
  // the exact directory from earlier desktop releases.
  const explicitDir = app.commandLine.getSwitchValue("user-data-dir").trim();
  const dir = explicitDir
    ? path.resolve(explicitDir)
    : path.join(app.getPath("appData"), LEGACY_BUNDLE_IDENTIFIER);
  activeConfigDir = dir;
  fs.mkdirSync(dir, { recursive: true });
  app.setPath("userData", dir);
}

/** Create the config directory on demand and return a path inside it. */
export function configPath(...segments: string[]): string {
  const dir = appConfigDir();
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, ...segments);
}
