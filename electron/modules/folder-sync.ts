import { randomUUID } from "node:crypto";
import type { CommandArgs } from "../ipc";
import { insertRow, tableColumns } from "./backup-restore";
import { getDatabase } from "./db";
import {
  digest,
  hash,
  identity,
  indexRows,
  type Ledger,
  publish,
  readLog,
  reconcile,
  type Snapshot,
} from "./sync-log";

const tableNames = {
  conversations: "conversation",
  turns: "turn",
  masteryItems: "mastery_item",
  masteryEvents: "mastery_event",
} as const;
const lookupKey = "learning.lookups.v1";
function marker() {
  return JSON.stringify(
    getDatabase()
      .prepare(
        "SELECT total_changes(),(SELECT data_version FROM pragma_data_version)",
      )
      .get(),
  );
}
function state(key: string) {
  const row = getDatabase()
    .prepare("SELECT value FROM app_state WHERE key=?")
    .get(key);
  return row ? JSON.parse(String(row.value)) : {};
}
function save(key: string, value: unknown) {
  getDatabase()
    .prepare(
      "INSERT INTO app_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",
    )
    .run(key, JSON.stringify(value), Date.now());
}
function session(dir: string) {
  const token = randomUUID(),
    before = marker();
  let plan: ReturnType<typeof reconcile> | undefined;
  let key = "",
    secret: Buffer;
  const ids = new Map<string, string>();
  function check(args: CommandArgs) {
    if (token !== args.token || before !== marker()) throw Error("sync_busy");
  }
  return {
    token,
    prepare(args: CommandArgs) {
      check(args);
      if (
        typeof args.secret !== "string" ||
        !/^[a-f0-9]{64}$/i.test(args.secret)
      )
        throw Error("sync_invalid_key");
      secret = Buffer.from(args.secret, "hex");
      key = `sync.v1.${hash(secret.toString("hex"))}`;
      const local = args.local as Snapshot;
      for (const row of local.masteryItems)
        ids.set(identity("masteryItems", row), String(row.id));
      const device = state("sync.device.v1");
      plan = reconcile(
        local,
        state(key),
        readLog(dir, secret),
        typeof device === "string" ? device : randomUUID(),
      );
      return {
        merged: plan.merged,
        affected: plan.affected,
        incoming: plan.incoming.size,
        outgoing: plan.outgoing.length,
        conflicts: plan.conflicts,
        deleted: [...plan.incoming].filter(
          (k) => plan?.winners.get(k)?.value === null && plan.rows.has(k),
        ).length,
      };
    },
    commit(args: CommandArgs) {
      if (!plan) throw Error("sync_expired");
      const db = getDatabase(),
        rows = args.tables as Record<string, Record<string, unknown>[]>,
        normalized = args.normalized as Snapshot;
      const projected = indexRows(normalized);
      const ledger: Ledger = {};
      for (const id of plan.affected)
        if (projected.has(`masteryItems:${id}`))
          plan.incoming.add(`masteryItems:${id}`);
      for (const [id, { revision, device }] of plan.winners)
        ledger[id] = {
          revision,
          device,
          digest: digest(
            (plan.incoming.has(id) ? projected : plan.rows).get(id) ?? null,
          ),
        };
      db.exec("BEGIN IMMEDIATE");
      try {
        check(args);
        for (const [collection, table] of Object.entries(tableNames)) {
          const c = collection as keyof typeof tableNames;
          const cols = tableColumns(table);
          const mapped = new Map(rows[table].map((row) => [row.id, row]));
          for (const k of plan.incoming) {
            const r = plan.winners.get(k);
            if (!r || r.collection !== c) continue;
            const id = c === "masteryItems" ? (ids.get(r.id) ?? r.id) : r.id;
            const row = mapped.get(r.id);
            if (row) insertRow(table, cols, { ...row, id }, true);
            else {
              db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
              if (c === "turns") {
                for (const table of [
                  "turn_annotation",
                  "memory_proposal",
                  "agent_job",
                ])
                  db.prepare(`DELETE FROM ${table} WHERE turn_id=?`).run(id);
                db.prepare(
                  "UPDATE conversation SET summary=NULL,summary_through_id=NULL WHERE summary_through_id=?",
                ).run(id);
              }
              if (c === "conversations") {
                db.prepare("DELETE FROM app_state WHERE key IN (?,?)").run(
                  `inputHints:${id}`,
                  `replyIdeas:${id}`,
                );
                db.prepare(
                  "UPDATE conversation SET parent_conversation_id=NULL WHERE parent_conversation_id=?",
                ).run(id);
              }
            }
          }
        }
        if ([...plan.incoming].some((k) => k.startsWith("savedLookups:")))
          save(lookupKey, normalized.savedLookups);
        if (plan.outgoing.length)
          save("sync.device.v1", plan.outgoing[0].device);
        save(key, ledger);
        publish(dir, secret, plan.outgoing);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
let current: ReturnType<typeof session> | undefined;
export const syncCommands = {
  sync_begin(args: CommandArgs) {
    current = session(String(args.directory));
    return current.token;
  },
  sync_prepare(args: CommandArgs) {
    if (!current) throw Error("sync_expired");
    return current.prepare(args);
  },
  sync_commit(args: CommandArgs) {
    if (!current) throw Error("sync_expired");
    try {
      current.commit(args);
    } finally {
      current = undefined;
    }
  },
  sync_cancel() {
    current = undefined;
  },
};
