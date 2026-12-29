import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import {
  lstatSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";

export const collections = [
  "conversations",
  "turns",
  "masteryItems",
  "masteryEvents",
  "savedLookups",
] as const;
type Collection = (typeof collections)[number];
type Row = Record<string, unknown>;
export type Snapshot = Record<Collection, Row[]>;
const change = z.object({
  collection: z.enum(collections),
  id: z.string().min(1).max(128),
  revision: z
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER - 1),
  device: z
    .string()
    .uuid()
    .regex(/^[a-f0-9-]+$/),
  value: z.record(z.string(), z.unknown()).nullable(),
});
type Change = z.infer<typeof change>;
const envelope = z.object({ version: z.literal(1), changes: z.array(change) });
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function identity(c: Collection, r: Row) {
  if (c === "masteryItems") return hash(`${r.targetLanguage}\n${r.key}`);
  if (c === "savedLookups") return hash(String(r.key));
  return String(r.id);
}
const keyOf = (c: Collection, id: string) => `${c}:${id}`;
type Stamp = Pick<Change, "revision" | "device">;
export type Ledger = Record<string, Stamp & { digest: string }>;
export function digest(r: Row | null) {
  return r ? hash(JSON.stringify(r, Object.keys(r).sort())) : "-";
}
function newer(a: Stamp, b: Stamp) {
  return (
    a.revision > b.revision ||
    (a.revision === b.revision && a.device > b.device)
  );
}
export function indexRows(data: Snapshot) {
  const rows = new Map<string, Row>();
  for (const c of collections)
    for (const row of data[c]) {
      const id = identity(c, row),
        key = keyOf(c, id);
      if (rows.has(key)) throw Error("duplicate_sync_identity");
      rows.set(key, { ...row, id });
    }
  return rows;
}
export function reconcile(
  local: Snapshot,
  ledger: Ledger,
  remote: Change[],
  device: string = randomUUID(),
) {
  const rows = indexRows(local),
    winners = new Map<string, Change>(),
    outgoing: Change[] = [];
  let conflicts = 0;
  for (const key of new Set([...rows.keys(), ...Object.keys(ledger)])) {
    const value = rows.get(key) ?? null,
      old = ledger[key],
      colon = key.indexOf(":");
    const changed = old?.digest !== digest(value);
    const record: Change = {
      collection: key.slice(0, colon) as Collection,
      id: key.slice(colon + 1),
      value,
      revision: changed ? (old?.revision ?? 0) + 1 : old.revision,
      device: changed ? device : old.device,
    };
    winners.set(key, record);
    if (changed) outgoing.push(record);
  }
  const bestRemote = new Map<string, Change>();
  for (const r of remote) {
    if (
      r.value &&
      (r.id !== r.value.id || identity(r.collection, r.value) !== r.id)
    )
      throw Error("invalid_sync_identity");
    const key = keyOf(r.collection, r.id),
      other = bestRemote.get(key);
    if (!other || newer(r, other)) bestRemote.set(key, r);
    else if (!newer(other, r) && digest(other.value) !== digest(r.value))
      throw Error("invalid_duplicate_revision");
  }
  for (const [k, seen] of Object.entries(ledger)) {
    const remote = bestRemote.get(k);
    if (!remote || newer(seen, remote)) throw Error("sync_download_required");
  }
  const incoming = new Set<string>();
  for (const [key, r] of bestRemote) {
    const prev = winners.get(key);
    if (
      prev &&
      prev.revision === r.revision &&
      prev.device !== r.device &&
      digest(prev.value) !== digest(r.value) &&
      (!ledger[key] || newer(r, ledger[key]))
    )
      conflicts++;
    if (!prev || newer(r, prev)) {
      winners.set(key, r);
      incoming.add(key);
    }
  }
  const merged: Snapshot = {
    conversations: [],
    turns: [],
    masteryItems: [],
    masteryEvents: [],
    savedLookups: [],
  };
  for (const [key, r] of winners) {
    if (!r.value) continue;
    const parent =
      r.collection === "turns"
        ? keyOf("conversations", String(r.value.conversationID))
        : r.collection === "masteryEvents"
          ? keyOf("masteryItems", identity("masteryItems", r.value))
          : null;
    if (parent && !winners.has(parent)) throw Error("sync_pending_parent");
    if (parent && !winners.get(parent)?.value) {
      const tombstone = { ...r, device, revision: r.revision + 1, value: null };
      winners.set(key, tombstone);
      outgoing.push(tombstone);
      incoming.add(key);
      continue;
    }
    merged[r.collection].push(r.value);
  }
  const affected = new Set<string>();
  for (const k of incoming) {
    const r = winners.get(k);
    if (r?.collection === "masteryEvents") {
      for (const value of [r.value, rows.get(k)])
        if (value) affected.add(identity("masteryItems", value));
    }
  }
  for (const row of merged.conversations) {
    if (
      row.parentConversationID &&
      !winners.get(keyOf("conversations", String(row.parentConversationID)))
        ?.value
    )
      row.parentConversationID = null;
  }
  return {
    merged,
    outgoing: outgoing.filter(
      (r) => winners.get(keyOf(r.collection, r.id)) === r,
    ),
    incoming,
    winners,
    conflicts,
    affected: [...affected],
    rows,
  };
}
export function seal(changes: Change[], secret: Buffer) {
  const nonce = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", secret, nonce);
  const body = JSON.stringify(envelope.parse({ version: 1, changes }));
  return Buffer.concat([
    nonce,
    cipher.update(body, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}
export function unseal(bytes: Buffer, secret: Buffer) {
  const cipher = createDecipheriv("aes-256-gcm", secret, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(-16));
  const json = Buffer.concat([
    cipher.update(bytes.subarray(12, -16)),
    cipher.final(),
  ]).toString("utf8");
  return envelope.parse(JSON.parse(json)).changes;
}
const limit = 64 * 1024 * 1024;
export function readLog(dir: string, secret: Buffer) {
  const remote: Change[] = [];
  let total = 0;
  for (const name of readdirSync(dir)) {
    if (name.endsWith(".clsync.icloud")) throw Error("sync_download_required");
    if (!name.endsWith(".clsync")) continue;
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.clsync$/i.test(name))
      throw Error("invalid_sync_file");
    const path = join(dir, name),
      info = lstatSync(path);
    total += info.size;
    if (!info.isFile() || info.size > limit || total > 256 * 1024 * 1024)
      throw Error("invalid_sync_file");
    for (const r of unseal(readFileSync(path), secret)) remote.push(r);
  }
  return remote;
}
export function publish(dir: string, secret: Buffer, outgoing: Change[]) {
  if (!outgoing.length) return;
  const data = seal(outgoing, secret);
  if (data.length > limit) throw Error("sync_size_limit");
  let total = data.length;
  for (const name of readdirSync(dir)) {
    if (name.endsWith(".clsync")) total += lstatSync(join(dir, name)).size;
    if (total > 4 * limit) throw Error("sync_size_limit");
  }
  const dest = join(dir, `${randomUUID()}.clsync`),
    tmp = `${dest}.tmp`;
  try {
    writeFileSync(tmp, data, { flag: "wx", mode: 0o600, flush: true });
    renameSync(tmp, dest);
  } finally {
    rmSync(tmp, { force: true });
  }
}
