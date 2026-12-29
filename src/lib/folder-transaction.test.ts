import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { closeDatabase, getDatabase } from "../../backend/modules/db";
import { syncCommands as sync } from "../../backend/modules/folder-sync";
import { publish } from "../../backend/modules/sync-log";
import { decodeSync } from "./backup";

vi.mock("../../backend/host", () => ({ app: { getPath: () => directory } }));
const directory = mkdtempSync(join(tmpdir(), "sync-test-"));
const secret = "ab".repeat(32);
it("commits the Swift log into SQLite, prevents races, and sends only edits", () => {
  try {
    copyFileSync(
      "src/lib/fixtures/swift-sync-v1.clsync",
      join(directory, "11111111-1111-4111-8111-111111111111.clsync"),
    );
    const db = getDatabase();
    const token = sync.sync_begin({ directory });
    const plan = sync.sync_prepare({
      token,
      secret,
      local: {
        conversations: [],
        turns: [],
        masteryItems: [],
        masteryEvents: [],
        savedLookups: [],
      },
    });
    expect(plan.incoming).toBe(5);
    const decoded = decodeSync(
      plan.merged as Parameters<typeof decodeSync>[0],
      plan.affected,
    );
    sync.sync_commit({ token, ...decoded });
    expect(db.prepare("SELECT title FROM conversation").get()?.title).toBe(
      "A snack",
    );
    expect(db.prepare("SELECT key FROM mastery_item").get()?.key).toBe(
      "vocab:apple",
    );
    const local = decoded.normalized;
    const again = sync.sync_begin({ directory });
    expect(sync.sync_prepare({ secret, token: again, local })).toMatchObject({
      incoming: 0,
      outgoing: 0,
    });
    db.exec("UPDATE conversation SET title='New title'");
    expect(() => sync.sync_commit({ token: again, ...decoded })).toThrow(
      /sync_busy/,
    );
    local.conversations[0].title = "New title";
    const edit = sync.sync_begin({ directory });
    const next = sync.sync_prepare({ secret, token: edit, local });
    expect(next).toMatchObject({ incoming: 0, outgoing: 1 });
    sync.sync_commit({
      token: edit,
      ...decodeSync(next.merged as Parameters<typeof decodeSync>[0]),
    });
    expect(
      readdirSync(directory).filter((f) => f.endsWith(".clsync")),
    ).toHaveLength(2);
    publish(directory, Buffer.from(secret, "hex"), [
      {
        collection: "conversations",
        id: "chat",
        value: null,
        revision: 3,
        device: "11111111-1111-4111-8111-111111111111",
      },
    ]);
    const deletion = sync.sync_begin({ directory });
    const removal = sync.sync_prepare({ token: deletion, secret, local });
    expect(removal.deleted).toBe(2);
    sync.sync_commit({
      token: deletion,
      ...decodeSync(removal.merged as Parameters<typeof decodeSync>[0]),
    });
    for (const table of ["conversation", "turn"])
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n).toBe(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM mastery_event").get()?.n).toBe(
      1,
    );
  } finally {
    closeDatabase();
    rmSync(directory, { recursive: true, force: true });
  }
});
