import fs from "node:fs";
import path from "node:path";
import { app, shell } from "electron";
import type { CommandArgs } from "../ipc";
import { appConfigDir } from "../paths";

// Learning-data backup export: the renderer assembles the JSON bundle, this
// writes it to Downloads and reveals it in the file manager. Import goes the
// other way through a renderer <input type="file">, which can read a chosen file
// natively.

function downloadsDir(): string {
  try {
    return app.getPath("downloads");
  } catch {
    return appConfigDir();
  }
}

export const backupCommands = {
  export_backup: (args: CommandArgs) => {
    // The renderer generates the timestamped name from a fixed template; path
    // separators are still stripped here so the name cannot redirect the write.
    const safeName = String(args.fileName ?? "").replace(/[/\\:]/g, "-");
    const dir = downloadsDir();
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, safeName);

    // Same atomic write as the profile: temp file + rename, so an interrupted
    // export never leaves a half-written backup that looks complete.
    const temporary = `${target}.tmp`;
    const handle = fs.openSync(temporary, "w");
    try {
      fs.writeFileSync(handle, String(args.content ?? ""), "utf8");
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    fs.renameSync(temporary, target);

    // Best-effort reveal; failing to open the file manager is not an export failure.
    try {
      shell.showItemInFolder(target);
    } catch {
      /* ignore */
    }
    return target;
  },
};
