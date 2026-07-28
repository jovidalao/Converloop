import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const writes: Array<Record<string, unknown>> = [];
  return {
    writes,
    targetLanguage: "English",
    db: {
      update: vi.fn(() => ({
        set: vi.fn((values: Record<string, unknown>) => ({
          where: vi.fn(async () => {
            writes.push(values);
          }),
        })),
      })),
    },
  };
});

vi.mock("../config", () => ({
  loadConfig: () => ({ targetLanguage: mocks.targetLanguage }),
}));
vi.mock("./client", () => ({ db: mocks.db }));

beforeEach(async () => {
  vi.resetModules();
  mocks.writes.length = 0;
  mocks.targetLanguage = "English";
  mocks.db.update.mockClear();
});

describe("target-language mastery scope", () => {
  it("gives identical external keys distinct English and Spanish identities", async () => {
    const { normalizeMasteryLanguageScope } = await import("./mastery-scope");
    const key = "grammar:present_tense";
    expect(`${normalizeMasteryLanguageScope("English")}\u0000${key}`).toBe(
      `en\u0000${key}`,
    );
    expect(`${normalizeMasteryLanguageScope("Spanish")}\u0000${key}`).toBe(
      `es\u0000${key}`,
    );
  });

  it("binds item upserts/reads and event timelines to language plus external key", async () => {
    const { masteryEventKeyInScope, masteryItemKeyInScope } = await import(
      "./mastery-scope"
    );
    const dialect = new SQLiteSyncDialect();
    const key = "grammar:present_tense";
    const englishItem = dialect.sqlToQuery(masteryItemKeyInScope("en", key));
    const spanishItem = dialect.sqlToQuery(masteryItemKeyInScope("es", key));
    const spanishEvents = dialect.sqlToQuery(masteryEventKeyInScope("es", key));

    expect(englishItem.sql).toContain('"mastery_item"."target_language" = ?');
    expect(englishItem.sql).toContain('"mastery_item"."key" = ?');
    expect(englishItem.params).toEqual(["en", key]);
    expect(spanishItem.params).toEqual(["es", key]);
    expect(spanishEvents.sql).toContain(
      '"mastery_event"."target_language" = ?',
    );
    expect(spanishEvents.sql).toContain('"mastery_event"."key" = ?');
    expect(spanishEvents.params).toEqual(["es", key]);
  });

  it("joins profile events to items by both target language and key", async () => {
    const { masteryItemEventJoin } = await import("./mastery-scope");
    const query = new SQLiteSyncDialect().sqlToQuery(masteryItemEventJoin());
    expect(query.sql).toContain(
      '"mastery_event"."target_language" = "mastery_item"."target_language"',
    );
    expect(query.sql).toContain('"mastery_event"."key" = "mastery_item"."key"');
  });

  it("creates a deterministic private-use scope for a future custom language", async () => {
    const { normalizeMasteryLanguageScope } = await import("./mastery-scope");
    const first = normalizeMasteryLanguageScope("Elvish Language");
    expect(first).toMatch(/^x-[a-z0-9-]+$/);
    expect(normalizeMasteryLanguageScope("Elvish Language")).toBe(first);
    expect(normalizeMasteryLanguageScope(first)).toBe(first);
    expect(normalizeMasteryLanguageScope("ES-mx")).toBe("es-mx");
    expect(normalizeMasteryLanguageScope("Another Custom Language")).not.toBe(
      first,
    );
  });

  it("normalizes display-language names before claiming legacy rows", async () => {
    const { ensureLegacyMasteryLanguageScope } = await import(
      "./mastery-scope"
    );
    await ensureLegacyMasteryLanguageScope("Spanish");

    expect(mocks.writes).toEqual([
      { targetLanguage: "es" },
      { targetLanguage: "es" },
      { targetLanguage: "es" },
    ]);
  });

  it("claims unassigned legacy rows once and never copies them on a later switch", async () => {
    const { ensureLegacyMasteryLanguageScope } = await import(
      "./mastery-scope"
    );
    await ensureLegacyMasteryLanguageScope("English");
    await ensureLegacyMasteryLanguageScope("es");

    expect(mocks.writes).toEqual([
      { targetLanguage: "en" },
      { targetLanguage: "en" },
      { targetLanguage: "en" },
    ]);
  });

  it("waits for the registered settings bootstrap before any fallback claim", async () => {
    const {
      ensureLegacyMasteryLanguageScope,
      registerMasteryLanguageBootstrap,
    } = await import("./mastery-scope");
    let releaseBootstrap: (() => void) | undefined;
    const bootstrap = new Promise<void>((resolve) => {
      releaseBootstrap = resolve;
    });
    registerMasteryLanguageBootstrap(bootstrap);

    const claim = ensureLegacyMasteryLanguageScope("English");
    await Promise.resolve();
    expect(mocks.writes).toEqual([]);

    releaseBootstrap?.();
    await claim;
    expect(mocks.writes).toEqual([
      { targetLanguage: "en" },
      { targetLanguage: "en" },
      { targetLanguage: "en" },
    ]);
  });

  it("reads the implicit active scope only after settings bootstrap completes", async () => {
    const {
      ensureLegacyMasteryLanguageScope,
      registerMasteryLanguageBootstrap,
    } = await import("./mastery-scope");
    let releaseBootstrap: (() => void) | undefined;
    const bootstrap = (async () => {
      await new Promise<void>((resolve) => {
        releaseBootstrap = resolve;
      });
      mocks.targetLanguage = "Spanish";
    })();
    registerMasteryLanguageBootstrap(bootstrap);

    const claim = ensureLegacyMasteryLanguageScope();
    await Promise.resolve();
    expect(mocks.writes).toEqual([]);

    releaseBootstrap?.();
    await expect(claim).resolves.toBe("es");
    expect(mocks.writes).toEqual([
      { targetLanguage: "es" },
      { targetLanguage: "es" },
      { targetLanguage: "es" },
    ]);
  });

  it("claims later restored conversation sentinels without copying across languages", async () => {
    const { ensureLegacyConversationLanguageScope } = await import(
      "./mastery-scope"
    );
    await ensureLegacyConversationLanguageScope("English");
    await ensureLegacyConversationLanguageScope("Spanish");

    expect(mocks.writes).toEqual([
      { targetLanguage: "en" },
      { targetLanguage: "en" },
      { targetLanguage: "en" },
      { targetLanguage: "en" },
      // The repeat is an UPDATE ... WHERE target_language = ''; existing rows
      // stay English while only a newly restored sentinel could become Spanish.
      { targetLanguage: "es" },
    ]);
  });
});
