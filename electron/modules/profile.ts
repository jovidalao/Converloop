import fs from "node:fs";
import path from "node:path";
import type { CommandArgs } from "../ipc";
import { configPath } from "../paths";

// learner-profile.md read/write. Writes are atomic (temp file + rename) so the
// conversation agent can never read a half-written profile. The file sits in the
// app config directory beside SQLite.

const PROFILE_FILE = "learner-profile.md";
const BACKUP_FILE = "learner-profile.bak.md";

function writeAtomic(target: string, content: string): void {
  const temporary = `${target}.tmp`;
  const handle = fs.openSync(temporary, "w");
  try {
    fs.writeFileSync(handle, content, "utf8");
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  fs.renameSync(temporary, target);
}

function readIfPresent(target: string): string | null {
  try {
    return fs.readFileSync(target, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export const profileCommands = {
  read_profile: () => readIfPresent(configPath(PROFILE_FILE)),

  write_profile: (args: CommandArgs) => {
    writeAtomic(configPath(PROFILE_FILE), String(args.content ?? ""));
  },

  /** Snapshot before an AI refresh: copy the profile to .bak. No-op if missing. */
  snapshot_profile: () => {
    const source = configPath(PROFILE_FILE);
    if (!fs.existsSync(source)) return;
    fs.copyFileSync(source, path.join(path.dirname(source), BACKUP_FILE));
  },

  /** Undo the last AI refresh. Returns the restored content, or null if no backup. */
  restore_profile: () => {
    const content = readIfPresent(configPath(BACKUP_FILE));
    if (content === null) return null;
    writeAtomic(configPath(PROFILE_FILE), content);
    return content;
  },
};
