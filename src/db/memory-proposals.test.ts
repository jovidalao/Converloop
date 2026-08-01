import type { SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const whereConditions: unknown[] = [];
  const proposal = {
    id: "proposal-1",
    createdAt: 10,
    updatedAt: 10,
    status: "pending" as const,
    agentId: "custom:observer-1",
    turnId: "turn-1",
    summary: "Track this expression",
    operationsJson: "[]",
    resultJson: null,
  };
  const orderBy = vi.fn(async () => [{ proposal }]);
  const where = vi.fn((condition: unknown) => {
    whereConditions.push(condition);
    return { orderBy };
  });
  const joinConversation = vi.fn(() => ({ where }));
  const joinTurn = vi.fn(() => ({ innerJoin: joinConversation }));
  const from = vi.fn(() => ({ innerJoin: joinTurn }));
  return {
    whereConditions,
    proposal,
    orderBy,
    where,
    joinConversation,
    joinTurn,
    from,
    db: { select: vi.fn(() => ({ from })) },
    ensureLegacyConversationLanguageScope: vi.fn(
      async (scope: string) => scope,
    ),
  };
});

vi.mock("./client", () => ({ db: mocks.db }));
vi.mock("./mastery-scope", () => ({
  ensureLegacyConversationLanguageScope:
    mocks.ensureLegacyConversationLanguageScope,
}));

import { listPendingMemoryProposalsForTargetLanguage } from "./memory-proposals";

beforeEach(() => {
  mocks.whereConditions.length = 0;
  mocks.orderBy.mockClear();
  mocks.where.mockClear();
  mocks.joinConversation.mockClear();
  mocks.joinTurn.mockClear();
  mocks.from.mockClear();
  mocks.db.select.mockClear();
  mocks.ensureLegacyConversationLanguageScope.mockClear();
});

describe("target-language memory proposal review", () => {
  it("returns only pending proposals joined to the captured target language", async () => {
    const result = await listPendingMemoryProposalsForTargetLanguage("es");

    expect(result).toEqual([mocks.proposal]);
    expect(mocks.ensureLegacyConversationLanguageScope).toHaveBeenCalledWith(
      "es",
    );
    expect(mocks.joinTurn).toHaveBeenCalledTimes(1);
    expect(mocks.joinConversation).toHaveBeenCalledTimes(1);

    const query = new SQLiteSyncDialect().sqlToQuery(
      mocks.whereConditions[0] as SQL,
    );
    expect(query.sql).toContain('"memory_proposal"."status" = ?');
    expect(query.sql).toContain('"conversation"."target_language" = ?');
    expect(query.params).toEqual(["pending", "es"]);
  });

  it("does not reuse one language's filter after switching scope", async () => {
    await listPendingMemoryProposalsForTargetLanguage("en");
    await listPendingMemoryProposalsForTargetLanguage("ja");

    const queries = mocks.whereConditions.map((condition) =>
      new SQLiteSyncDialect().sqlToQuery(condition as SQL),
    );
    expect(queries.map((query) => query.params)).toEqual([
      ["pending", "en"],
      ["pending", "ja"],
    ]);
  });
});
