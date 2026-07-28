import type { SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const whereConditions: unknown[] = [];
  const statusCounts: number[] = [];
  return {
    whereConditions,
    statusCounts,
    getRecentProductionTurns: vi.fn(),
    ensureLegacyConversationLanguageScope: vi.fn(async () => "es"),
    ensureLegacyMasteryLanguageScope: vi.fn(async () => "es"),
    db: {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(async (condition: unknown) => {
            whereConditions.push(condition);
            return [{ n: statusCounts.shift() ?? 0 }];
          }),
        })),
      })),
    },
  };
});

vi.mock("./client", () => ({ db: mocks.db }));
vi.mock("./mastery-scope", async () => {
  const [{ eq }, { masteryItem }] = await Promise.all([
    import("drizzle-orm"),
    import("./schema"),
  ]);
  return {
    currentMasteryLanguageScope: () => "es",
    ensureLegacyConversationLanguageScope:
      mocks.ensureLegacyConversationLanguageScope,
    ensureLegacyMasteryLanguageScope: mocks.ensureLegacyMasteryLanguageScope,
    masteryItemInScope: (scope: string) =>
      eq(masteryItem.targetLanguage, scope),
  };
});
vi.mock("./turns", () => ({
  getRecentProductionTurns: mocks.getRecentProductionTurns,
  parseTurnFeedback: (json: string | null) => ({
    analysis: json ? JSON.parse(json) : null,
  }),
}));

import { getProficiencyInput } from "./proficiency";

function analysis(options: { issues?: number; gap?: boolean }) {
  return JSON.stringify({
    issues: Array.from({ length: options.issues ?? 0 }, () => ({
      issue: true,
    })),
    expression_gap: options.gap
      ? { target_expression: "Quería decirlo" }
      : null,
  });
}

beforeEach(() => {
  mocks.whereConditions.length = 0;
  mocks.statusCounts.length = 0;
  mocks.getRecentProductionTurns.mockReset();
  mocks.ensureLegacyConversationLanguageScope.mockClear();
  mocks.ensureLegacyMasteryLanguageScope.mockClear();
  mocks.db.select.mockClear();
});

describe("target-language proficiency input", () => {
  it("uses one captured scope for production turns and effective mastery counts", async () => {
    mocks.getRecentProductionTurns.mockResolvedValue([
      {
        userInput: "Me gustan las manzanas",
        analysisJson: analysis({}),
        explainCount: 0,
        bilingualCount: 0,
      },
      {
        userInput: "I need help",
        analysisJson: analysis({ gap: true }),
        explainCount: 1,
        bilingualCount: 0,
      },
      {
        userInput: "Él ir a casa",
        analysisJson: analysis({ issues: 1 }),
        explainCount: 0,
        bilingualCount: 1,
      },
    ]);
    mocks.statusCounts.push(7, 2);

    const input = await getProficiencyInput(10);

    expect(mocks.ensureLegacyConversationLanguageScope).toHaveBeenCalledWith(
      undefined,
    );
    expect(mocks.getRecentProductionTurns).toHaveBeenCalledWith("es", 10);
    expect(input).toMatchObject({
      sampleTurns: 3,
      avgInputWords: 4,
      errorsPer100Words: 12.5,
      gapRate: 1 / 3,
      assistRate: 2 / 3,
      knownCount: 7,
      strugglingCount: 2,
    });

    const queries = mocks.whereConditions.map((condition) =>
      new SQLiteSyncDialect().sqlToQuery(condition as SQL),
    );
    expect(queries).toHaveLength(2);
    for (const query of queries) {
      expect(query.sql).toContain('"mastery_item"."target_language" = ?');
      expect(query.sql).toContain(
        'coalesce("mastery_item"."status_override", "mastery_item"."status") = ?',
      );
      expect(query.params[0]).toBe("es");
    }
    expect(queries.map((query) => query.params[1])).toEqual([
      "known",
      "struggling",
    ]);
  });
});
