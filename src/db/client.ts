import { drizzle } from "drizzle-orm/sqlite-proxy";
import { invoke } from "../native";
import * as schema from "./schema";

// Drizzle sqlite-proxy bridge: SQLite lives in the native service (see
// electron/modules/db.ts, which also runs the migrations), so Drizzle-generated
// SQL is handed across IPC for execution there.
//
// Contract (drizzle-orm/sqlite-proxy): the callback returns { rows }.
//   - run            → write operation, returns { rows: [] }
//   - all / values   → { rows: any[][] }  (each row a value array in column order)
//   - get            → { rows: any[] }    (single-row value array)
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

    const values = await invoke<unknown[][]>("db_select", { sql, params });
    return { rows: method === "get" ? (values[0] ?? []) : values };
  },
  { schema },
);
