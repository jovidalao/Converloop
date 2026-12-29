import { z } from "zod";
import { getAppState, setAppState } from "./app-state";

export const lookupKey = "learning.lookups.v1";
export const studyKey = "learning.practice.v1";
export const lookupSchema = z
  .object({
    id: z.string().min(1).max(128),
    key: z.string().min(1),
    headword: z.string().trim().min(1),
    meaning: z.string().trim().min(1),
    reading: z.string().nullish(),
    kind: z.string(),
    lookupJSON: z.string(),
    selection: z.string(),
    sourceText: z.string(),
    conversationID: z.string().nullish(),
    turnID: z.string().nullish(),
    targetLanguage: z.string().min(1),
    nativeLanguage: z.string(),
    masteryKey: z.string().nullish(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .refine((r) => r.key.startsWith(`${r.targetLanguage}|`));
export type Lookup = z.infer<typeof lookupSchema>;
export async function lookups() {
  return lookupSchema
    .array()
    .parse(JSON.parse((await getAppState(lookupKey)) ?? "[]"));
}
export function lookupIdentity(scope: string, text: string) {
  return (
    scope +
    "|" +
    text.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ")
  );
}
let chain: Promise<void> = Promise.resolve();
function serialize(write: () => Promise<void>) {
  const job = chain.then(write);
  chain = job.catch(() => {});
  return job;
}
export function saveLookup(item: Lookup, remove = false) {
  return serialize(async () => {
    const rows = await lookups(),
      old = rows.find((r) => r.key === item.key);
    const next = rows.filter((r) => r.key !== item.key);
    if (!remove)
      next.unshift(
        lookupSchema.parse({
          ...item,
          id: old?.id ?? item.id,
          createdAt: old?.createdAt ?? item.createdAt,
        }),
      );
    await setAppState(lookupKey, JSON.stringify(next));
  });
}
const attempt = z.object({
  at: z.number(),
  mode: z.enum(["review", "shadow", "translate"]),
  scope: z.string(),
  text: z.string(),
  response: z.string(),
  matched: z.boolean(),
  stage: z.number(),
  due: z.number(),
});
export type Attempt = z.infer<typeof attempt>;
export async function history() {
  return attempt
    .array()
    .parse(JSON.parse((await getAppState(studyKey)) ?? "[]"));
}
export function schedule(previous: number, matched: boolean, at: number) {
  const stage = matched ? Math.min(6, previous + 1) : 0;
  return {
    stage,
    due: at + [10 / 1440, 1, 3, 7, 14, 30, 60][stage] * 86400000,
  };
}
export function practice(entry: Omit<Attempt, "at" | "stage" | "due">) {
  return serialize(async () => {
    const rows = await history(),
      at = Date.now();
    const last = rows.find(
      (r) =>
        r.text === entry.text &&
        r.scope === entry.scope &&
        r.mode === entry.mode,
    );
    rows.unshift({
      ...entry,
      at,
      ...schedule(last?.stage ?? 0, entry.matched, at),
    });
    await setAppState(studyKey, JSON.stringify(rows));
  });
}
