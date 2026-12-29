import type { SQLInputValue } from "node:sqlite";
import type { CommandArgs } from "../ipc";
import { getDatabase } from "./db";

// Whole-table restore from a backup bundle. It runs in one transaction: a
// failure part-way through must leave every table as it was, never a mix of
// restored and cleared data.

const RESTORABLE_TABLES = new Set([
  "mastery_item",
  "mastery_event",
  "conversation",
  "turn",
  "learning_agent",
  "turn_annotation",
  "memory_proposal",
  "agent_job",
  "learning_project",
  "app_state",
  "can_do_goal",
]);

interface RestoreTable {
  name: string;
  rows: Record<string, unknown>[];
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function snakeCase(name: string): string {
  return name.replace(/[A-Z]/g, (character) => `_${character.toLowerCase()}`);
}

export function tableColumns(table: string): Set<string> {
  const rows = getDatabase()
    .prepare(`PRAGMA table_info(${quoteIdentifier(table)})`)
    .all() as { name: string }[];
  if (rows.length === 0) {
    throw new Error(`restore table does not exist: ${table}`);
  }
  return new Set(rows.map((row) => row.name));
}

function bindValue(table: string, value: unknown): SQLInputValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" || typeof value === "string") return value;
  throw new Error(`nested JSON is not a database value in ${table}`);
}

export function insertRow(
  table: string,
  allowedColumns: Set<string>,
  row: Record<string, unknown>,
  merge = false,
): void {
  // Backup rows use Drizzle's camelCase property names. Intersecting them with
  // the live schema means an unknown extension field is ignored rather than
  // failing the restore, matching how the portable envelope behaves.
  const entries = Object.entries(row)
    .map(([name, value]) => [snakeCase(name), value] as const)
    .filter(([column]) => allowedColumns.has(column));
  if (entries.length === 0) {
    throw new Error(`restore row for ${table} has no recognized columns`);
  }
  const columns = entries.map(([column]) => quoteIdentifier(column)).join(", ");
  const placeholders = entries.map(() => "?").join(", ");
  const updates = entries
    .map(([name]) => name)
    .filter(
      (name) =>
        !["id", "internal_instruction", "copied_from_turn_id"].includes(name),
    )
    .map((name) => `${quoteIdentifier(name)}=excluded.${quoteIdentifier(name)}`)
    .join(", ");
  const suffix = merge ? ` ON CONFLICT(id) DO UPDATE SET ${updates}` : "";
  getDatabase()
    .prepare(
      `INSERT INTO ${quoteIdentifier(table)} (${columns}) VALUES (${placeholders})${suffix}`,
    )
    .run(...entries.map(([, value]) => bindValue(table, value)));
}

export const backupRestoreCommands = {
  restore_backup_tables: (args: CommandArgs) => {
    const plan = (args.plan ?? []) as RestoreTable[];
    const seen = new Set<string>();
    for (const entry of plan) {
      if (!RESTORABLE_TABLES.has(entry.name) || seen.has(entry.name)) {
        throw new Error(`invalid restore table: ${entry.name}`);
      }
      seen.add(entry.name);
    }

    const db = getDatabase();
    db.exec("BEGIN");
    try {
      for (const entry of plan) {
        const columns = tableColumns(entry.name);
        db.exec(
          entry.name === "app_state"
            ? "DELETE FROM app_state WHERE key NOT GLOB 'sync.*'"
            : `DELETE FROM ${quoteIdentifier(entry.name)}`,
        );
        for (const row of entry.rows) {
          if (entry.name === "app_state" && String(row.key).startsWith("sync."))
            continue;
          insertRow(entry.name, columns, row);
        }
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },
};
