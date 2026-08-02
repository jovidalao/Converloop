import { drizzle } from "drizzle-orm/sqlite-proxy";
import { invoke } from "../native";
import * as schema from "./schema";

// Drizzle sqlite-proxy bridge: SQLite lives in the Electron main process (see
// electron/modules/db.ts, which also runs the migrations), so Drizzle-generated
// SQL is handed across IPC for execution there.
//
// Contract (drizzle-orm/sqlite-proxy): the callback returns { rows }.
//   - run            → write operation, returns { rows: [] }
//   - all / values   → { rows: any[][] }  (each row a value array in column order)
//   - get            → { rows: any[] }    (single-row value array)
// db_select returns object rows ({column: value}) whose key order matches the
// SELECT, so Object.values restores the value array Drizzle expects.
//
// SQLite is single-writer. Background correction bookkeeping (the orchestrator's
// void analysisPromise) can write concurrently with the next turn's persistTurn,
// which occasionally triggers SQLITE_BUSY. All writes are chained into one
// promise and executed one at a time; reads are unaffected and stay concurrent.
// Failures do not break the chain: the catch only keeps the queue moving, and the
// real result is still thrown back to the caller through `next`.
let writeChain: Promise<unknown> = Promise.resolve();

export const db = drizzle(
  async (sql, params, method) => {
    if (method === "run") {
      const next = writeChain.then(() => invoke("db_execute", { sql, params }));
      writeChain = next.catch(() => {});
      await next;
      return { rows: [] };
    }

    // Caveat: a JOIN selecting two columns with the same name would collapse them
    // in the object form and break this positional reconstruction — alias such
    // columns if that is ever needed.
    const rows = await invoke<Record<string, unknown>[]>("db_select", {
      sql,
      params,
    });
    const values = rows.map((row) => Object.values(row));
    return { rows: method === "get" ? (values[0] ?? []) : values };
  },
  { schema },
);
