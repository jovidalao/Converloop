// Guards the fact stated at the top of schema.ts: Electron's migration history
// and this file's Drizzle tables are kept in sync manually, with no shared source
// of truth. The test parses the SQL values the main process actually executes and
// diffs their columns against each Drizzle table, so a one-sided edit fails CI
// instead of surfacing later as a runtime write error.
import { getTableColumns, type Table } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { MIGRATIONS } from "../../electron/modules/migrations";
import {
  agentJob,
  appState,
  canDoGoal,
  conversation,
  learningAgent,
  learningProject,
  masteryEvent,
  masteryItem,
  memoryProposal,
  turn,
  turnAnnotation,
} from "./schema";

const MIGRATION_SQL = MIGRATIONS.map((migration) => migration.sql).join("\n");

// Each Drizzle table paired with the SQL table name used in the migrations.
const TABLES: [string, Table][] = [
  ["mastery_item", masteryItem],
  ["mastery_event", masteryEvent],
  ["conversation", conversation],
  ["learning_agent", learningAgent],
  ["turn_annotation", turnAnnotation],
  ["memory_proposal", memoryProposal],
  ["agent_job", agentJob],
  ["learning_project", learningProject],
  ["can_do_goal", canDoGoal],
  ["app_state", appState],
  ["turn", turn],
];

function addColumn(
  columns: Record<string, Set<string>>,
  table: string,
  column: string,
): void {
  if (!columns[table]) columns[table] = new Set();
  columns[table].add(column);
}

// Every column a table has ever gained: each CREATE TABLE plus every later
// ALTER TABLE ... ADD COLUMN. A recreated table (the language namespace
// migration) is intentionally unioned with the original definition.
function migrationColumnsByTable(
  migrationSql: string,
): Record<string, Set<string>> {
  const columns: Record<string, Set<string>> = {};

  for (const match of migrationSql.matchAll(
    /CREATE TABLE (?:IF NOT EXISTS )?(\w+) \(([\s\S]*?)\);/g,
  )) {
    const [, table, body] = match;
    for (const line of body.split("\n")) {
      const name = line.trim().split(/\s+/)[0]?.replace(/,$/, "");
      if (
        name &&
        !["PRIMARY", "UNIQUE", "FOREIGN", "CHECK", "CONSTRAINT"].includes(name)
      ) {
        addColumn(columns, table, name);
      }
    }
  }

  for (const match of migrationSql.matchAll(
    /ALTER TABLE (\w+) ADD COLUMN (\w+)/g,
  )) {
    const [, table, column] = match;
    addColumn(columns, table, column);
  }

  return columns;
}

function migration(version: number) {
  const found = MIGRATIONS.find((entry) => entry.version === version);
  expect(found, `migration v${version} is missing`).toBeDefined();
  return found!;
}

describe("schema.ts stays in sync with Electron migrations", () => {
  const migrationColumns = migrationColumnsByTable(MIGRATION_SQL);

  it("keeps the shipped migrations append-only and contiguous", () => {
    expect(MIGRATIONS.map((entry) => entry.version)).toEqual(
      Array.from({ length: 61 }, (_, index) => index + 1),
    );
  });

  it("keeps the shipped v1 mastery migration byte-sensitive table form", () => {
    expect(migration(1)).toMatchObject({
      description: "create_mastery_item",
    });
    expect(migration(1).sql).toMatch(
      /^CREATE TABLE IF NOT EXISTS mastery_item \(/,
    );
  });

  it.each(
    TABLES,
  )("%s matches the native migration table", (sqlTableName, table) => {
    const native = migrationColumns[sqlTableName];
    expect(
      native,
      `no CREATE TABLE for "${sqlTableName}" found in migrations.ts`,
    ).toBeDefined();

    const drizzleColumns = new Set(
      Object.values(getTableColumns(table)).map(
        (column) => (column as { name: string }).name,
      ),
    );

    const missingInNative = [...drizzleColumns].filter(
      (column) => !native.has(column),
    );
    const missingInSchema = [...native].filter(
      (column) => !drizzleColumns.has(column),
    );

    expect(
      missingInNative,
      `schema.ts "${sqlTableName}" has columns migrations.ts does not create`,
    ).toEqual([]);
    expect(
      missingInSchema,
      `migrations.ts "${sqlTableName}" has columns schema.ts does not declare`,
    ).toEqual([]);
  });

  it("registers an append-only turn-provenance migration with legacy macro backfill", () => {
    const entry = migration(59);
    expect(entry.description).toBe("add_turn_provenance");
    expect(entry.sql).toContain(
      "ALTER TABLE turn ADD COLUMN origin TEXT NOT NULL DEFAULT 'user_authored'",
    );
    expect(entry.sql).toContain(
      "ALTER TABLE turn ADD COLUMN internal_instruction TEXT",
    );
    expect(entry.sql).toMatch(
      /SET internal_instruction = user_input,\s*user_input = display_text,\s*origin = 'prompt_command'/,
    );
    expect(entry.sql).toMatch(
      /UPDATE conversation\s*SET summary = NULL,\s*summary_through_id = NULL/,
    );
    expect(entry.sql).toContain("origin = 'training_kickoff'");
    expect(entry.sql).toContain("origin = 'system_action'");
  });

  it("registers v60 language-scoped mastery with one-time legacy assignment", () => {
    const entry = migration(60);
    expect(entry.description).toBe("namespace_mastery_by_target_language");
    expect(entry.sql).toContain(
      "CREATE UNIQUE INDEX mastery_item_language_key_idx",
    );
    expect(entry.sql).toContain(
      "ON mastery_event (target_language, key, created_at)",
    );
    expect(entry.sql).toMatch(/SELECT\s+id, '', type, key, label, status/);
    expect(entry.sql).toMatch(/SELECT\s+id, created_at, turn_id, ''/);
  });

  it("registers v61 stable target-language ownership for conversations", () => {
    const entry = migration(61);
    expect(entry.description).toBe("add_conversation_target_language");
    expect(entry.sql).toContain(
      "ALTER TABLE conversation ADD COLUMN target_language TEXT NOT NULL DEFAULT ''",
    );
  });
});
