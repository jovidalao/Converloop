import type { SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const whereConditions: unknown[] = [];
  const rows = [
    {
      id: "annotation-1",
      turnId: "turn-1",
      agentId: "custom:observer-1",
      title: "Fluency note",
      bodyMd: "Try linking these two clauses.",
      payloadJson: null,
      createdAt: 120,
      conversationId: "conversation-1",
      conversationTitle: "Speaking practice",
      turnCreatedAt: 100,
    },
  ];
  const offset = vi.fn(async () => rows);
  const limit = vi.fn(() => ({ offset }));
  const orderBy = vi.fn(() => ({ limit }));
  const where = vi.fn((condition: unknown) => {
    whereConditions.push(condition);
    return { orderBy };
  });
  const joinConversation = vi.fn(() => ({ where }));
  const joinTurn = vi.fn(() => ({ innerJoin: joinConversation }));
  const from = vi.fn(() => ({ innerJoin: joinTurn }));
  return {
    rows,
    whereConditions,
    offset,
    limit,
    orderBy,
    where,
    joinConversation,
    joinTurn,
    from,
    db: { select: vi.fn(() => ({ from })) },
  };
});

vi.mock("./client", () => ({ db: mocks.db }));
vi.mock("./mastery-scope", () => ({
  ensureLegacyConversationLanguageScope: vi.fn(async (scope: string) => scope),
}));

import { listRecentLearningDataAnnotations } from "./turn-annotations";

beforeEach(() => {
  mocks.whereConditions.length = 0;
  mocks.limit.mockClear();
  mocks.offset.mockClear();
  mocks.orderBy.mockClear();
  mocks.where.mockClear();
  mocks.joinConversation.mockClear();
  mocks.joinTurn.mockClear();
  mocks.from.mockClear();
  mocks.db.select.mockClear();
});

describe("Learning Data annotations", () => {
  it("returns observer notes with auditable conversation metadata", async () => {
    const result = await listRecentLearningDataAnnotations("en", 25, 50);

    expect(result).toEqual(mocks.rows);
    expect(result[0]).toMatchObject({
      turnId: "turn-1",
      agentId: "custom:observer-1",
      conversationId: "conversation-1",
      conversationTitle: "Speaking practice",
      turnCreatedAt: 100,
    });
    expect(mocks.joinTurn).toHaveBeenCalledTimes(1);
    expect(mocks.joinConversation).toHaveBeenCalledTimes(1);
    expect(mocks.limit).toHaveBeenCalledWith(25);
    expect(mocks.offset).toHaveBeenCalledWith(50);

    const query = new SQLiteSyncDialect().sqlToQuery(
      mocks.whereConditions[0] as SQL,
    );
    expect(query.sql).toContain('"conversation"."target_language" = ?');
    expect(query.params).toEqual(["en"]);
  });

  it("bounds the review query instead of loading an unbounded history", async () => {
    await listRecentLearningDataAnnotations("en", 999);
    expect(mocks.limit).toHaveBeenLastCalledWith(200);

    await listRecentLearningDataAnnotations("en", 0);
    expect(mocks.limit).toHaveBeenLastCalledWith(1);
    expect(mocks.offset).toHaveBeenLastCalledWith(0);
  });

  it("keeps each target language in its own observation review", async () => {
    await listRecentLearningDataAnnotations("es");
    await listRecentLearningDataAnnotations("ja");

    const queries = mocks.whereConditions.map((condition) =>
      new SQLiteSyncDialect().sqlToQuery(condition as SQL),
    );
    expect(queries.map((query) => query.params)).toEqual([["es"], ["ja"]]);
  });
});
