import fs from "node:fs";
import path from "node:path";
import type { CommandArgs } from "../ipc";
import { configPath } from "../paths";

// Cleanup support for relationship-memory Markdown created by old releases.

const DIR_NAME = "persona-memories";

/**
 * Ids become file names, so they are restricted to a character set that cannot
 * traverse directories or reach outside the memory folder.
 */
function validateId(id: string): void {
  if (id.length === 0 || id.length > 80 || !/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new Error("Invalid persona memory id");
  }
}

function memoryDir(): string {
  const dir = configPath(DIR_NAME);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export const personaMemoryCommands = {
  delete_persona_memory: (args: CommandArgs) => {
    const id = String(args.id ?? "");
    validateId(id);
    fs.rmSync(path.join(memoryDir(), `${id}.md`), { force: true });
  },

  list_persona_memory_ids: () =>
    fs
      .readdirSync(memoryDir())
      .filter((name) => name.endsWith(".md"))
      .map((name) => name.slice(0, -".md".length))
      .filter((id) => /^[A-Za-z0-9_-]{1,80}$/.test(id))
      .sort(),
};
