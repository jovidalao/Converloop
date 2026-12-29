import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  digest,
  indexRows,
  type Ledger,
  reconcile,
  type Snapshot,
  seal,
  unseal,
} from "../../electron/modules/sync-log";
import { lookupIdentity, schedule } from "../db/study";
import { decodeSync } from "./backup";

const secret = Buffer.alloc(32, 171);
const bytes = readFileSync("src/lib/fixtures/swift-sync-v1.clsync");
const rows = unseal(bytes, secret);
const blank: Snapshot = {
  conversations: [],
  turns: [],
  masteryItems: [],
  masteryEvents: [],
  savedLookups: [],
};
describe("encrypted folder sync", () => {
  it("imports the five SwiftData collections and round trips the desktop projection", () => {
    const { merged } = reconcile(blank, {}, rows);
    const { tables, normalized } = decodeSync(
      merged as Parameters<typeof decodeSync>[0],
    );
    expect(tables.turn[0].conversationId).toBe("chat");
    expect(tables.mastery_item[0].key).toBe("vocab:apple");
    expect(normalized.savedLookups[0].meaning).toBe("苹果");
    const delta = reconcile(normalized, {}, []).outgoing;
    expect(delta.length).toBe(5);
    const packet = seal(delta, secret);

    expect(unseal(packet, secret)).toEqual(delta);
    const ledger: Ledger = {};
    for (const [k, v] of indexRows(normalized))
      ledger[k] = { revision: 1, device: delta[0].device, digest: digest(v) };
    expect(reconcile(normalized, ledger, delta).outgoing).toEqual([]);
  });
  it("rejects wrong keys and modified files", () => {
    expect(() => unseal(bytes, Buffer.alloc(32))).toThrow();
    const corrupt = Buffer.from(bytes);
    corrupt[20] ^= 1;
    expect(() => unseal(corrupt, secret)).toThrow();
  });
  it("resolves simultaneous edits independently of packet order", () => {
    const a = rows.find((r) => r.collection === "conversations");
    if (!a) throw Error();
    const b = {
      ...a,
      device: "ffffffff-ffff-4fff-bfff-ffffffffffff",
      value: { ...a.value, title: "Winner" },
    };
    expect(reconcile(blank, {}, [a, b]).merged).toEqual(
      reconcile(blank, {}, [b, a]).merged,
    );
    expect(reconcile(blank, {}, [a, b]).merged.conversations[0].title).toBe(
      "Winner",
    );
  });
  it("does not import an orphan when its parent was deleted", () => {
    const deleted = rows
      .filter((r) => r.collection === "conversations")
      .map((r) => ({ ...r, revision: 2, value: null }));
    expect(reconcile(blank, {}, [...deleted, ...rows]).merged.turns).toEqual(
      [],
    );
  });
  it("requires previous files to be available and propagates parent deletion", () => {
    const normalized = reconcile(blank, {}, rows).merged;
    const ledger: Ledger = {};
    for (const [k, row] of indexRows(normalized))
      ledger[k] = { revision: 1, device: rows[0].device, digest: digest(row) };
    expect(() => reconcile(normalized, ledger, [])).toThrow(
      "sync_download_required",
    );
    const parent = rows.find((r) => r.collection === "conversations");
    if (!parent) throw Error();
    const plan = reconcile(normalized, ledger, [
      ...rows,
      { ...parent, revision: 2, value: null },
    ]);
    expect(plan.outgoing).toMatchObject([
      { value: null, collection: "turns", revision: 2 },
    ]);
  });
  it("separates review intervals and lookup scopes", () => {
    expect(schedule(1, true, 0).due).toBe(3 * 86400000);
    expect(schedule(5, false, 0).due).toBe(600000);
    expect(lookupIdentity("en", "  Give  UP ")).toBe("en|give up");
  });
});
