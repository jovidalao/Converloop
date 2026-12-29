import { createHash } from "node:crypto";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { CommandArgs } from "../ipc";
import { configPath } from "../paths";
import { MIGRATIONS } from "./migrations";

// SQLite access through Node's built-in driver. The app bundles Node 24 or newer, whose
// built-in node:sqlite covers everything the plugin did, so the app keeps a
// zero-native-dependency database layer.
//
// The file name and location are unchanged (`lang-agent.db` in the app config
// directory), which lets an existing desktop install open its own data.

const DATABASE_FILE = "lang-agent.db";

let database: DatabaseSync | null = null;

/**
 * sqlx's bookkeeping table, recreated with the same shape so a database written
 * by the previous native build is understood here and vice versa. Existing installs
 * already hold rows for versions 1-61 and must not re-run them.
 */
const CREATE_MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS _sqlx_migrations (
    version BIGINT PRIMARY KEY,
    description TEXT NOT NULL,
    installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    success BOOLEAN NOT NULL,
    checksum BLOB NOT NULL,
    execution_time BIGINT NOT NULL
);`;

/** sqlx checksums migrations with SHA-384; matched so the table stays coherent. */
function checksum(sql: string): Uint8Array {
  return new Uint8Array(createHash("sha384").update(sql, "utf8").digest());
}

function runMigrations(db: DatabaseSync): void {
  db.exec(CREATE_MIGRATIONS_TABLE);
  const applied = new Set(
    db
      .prepare("SELECT version FROM _sqlx_migrations WHERE success = 1")
      .all()
      .map((row) => Number((row as { version: number | bigint }).version)),
  );

  const record = db.prepare(
    `INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time)
     VALUES (?, ?, 1, ?, ?)`,
  );

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    const startedAt = process.hrtime.bigint();
    // Each migration is atomic: a failure part-way through a multi-statement
    // script must not leave the schema half-changed and unrecorded.
    db.exec("BEGIN");
    try {
      db.exec(migration.sql);
      record.run(
        migration.version,
        migration.description,
        checksum(migration.sql),
        Number(process.hrtime.bigint() - startedAt),
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw new Error(
        `migration ${migration.version} (${migration.description}) failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

export function getDatabase(): DatabaseSync {
  if (database) return database;
  const db = new DatabaseSync(configPath(DATABASE_FILE));
  // Match the connection defaults sqlx used, so concurrency behaviour and the
  // on-disk journal format do not change under an existing install.
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  runMigrations(db);
  database = db;
  return db;
}

export function closeDatabase(): void {
  database?.close();
  database = null;
}

/**
 * node:sqlite binds only null / number / bigint / string / Uint8Array. Drizzle
 * can hand over booleans (and, defensively, Dates), which SQLite stores as
 * integers; converting here keeps the call sites unchanged.
 */
function bindable(value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.getTime();
  return value as SQLInputValue;
}

function parameters(args: CommandArgs): SQLInputValue[] {
  const values = args.params;
  if (values === undefined || values === null) return [];
  if (!Array.isArray(values)) throw new Error("db_params_invalid");
  return values.map(bindable);
}

function statement(args: CommandArgs): string {
  const sql = args.sql;
  if (typeof sql !== "string") throw new Error("db_sql_invalid");
  return sql;
}

export const databaseCommands = {
  // Joins can select two columns named "id". Keep the SQL column order
  // directly instead of losing one field to duplicate object keys.
  db_select: (args: CommandArgs) => {
    const query = getDatabase().prepare(statement(args));
    query.setReturnArrays(true);
    return query.all(...parameters(args));
  },

  db_execute: (args: CommandArgs) => {
    const result = getDatabase()
      .prepare(statement(args))
      .run(...parameters(args));
    return {
      rowsAffected: Number(result.changes),
      lastInsertId: Number(result.lastInsertRowid),
    };
  },
};
