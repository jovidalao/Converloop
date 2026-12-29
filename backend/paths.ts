import fs from "node:fs";
import path from "node:path";
import { app } from "./host";

// Every desktop release stored its data (SQLite, learner-profile.md, downloaded
// STT models, persona memories) in `<appData>/<bundle identifier>` on macOS and
// Windows alike. Keep that directory so existing installs keep their learning data.
const LEGACY_BUNDLE_IDENTIFIER = "com.langagent.app";

export function appConfigDir(): string {
  return path.join(app.getPath("appData"), LEGACY_BUNDLE_IDENTIFIER);
}

/** Create the config directory on demand and return a path inside it. */
export function configPath(...segments: string[]): string {
  const dir = appConfigDir();
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, ...segments);
}
