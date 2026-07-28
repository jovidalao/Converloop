import { and, desc, eq, notLike, sql } from "drizzle-orm";
import { db } from "../db/client";
import type { MasteryStatus, MasteryType } from "../db/mastery-logic";
import {
  ensureLegacyMasteryLanguageScope,
  masteryEventInScope,
  masteryItemEventJoin,
  masteryItemInScope,
} from "../db/mastery-scope";
import { masteryEvent, masteryItem } from "../db/schema";

/**
 * The maintainer's complete read model.  Deliberately omit labels, examples,
 * notes, event payloads, turn ids, conversation ids, and transcript text: all
 * of those fields can contain ordinary personal conversation content.
 */
export interface LearningSnapshotItem {
  key: string;
  type: MasteryType;
}

export interface WeakLearningSnapshotItem extends LearningSnapshotItem {
  errorCount: number;
  seenCount: number;
  status: MasteryStatus;
  lastSeenAt: number;
}

export interface MaintainerLearningSnapshot {
  weak: WeakLearningSnapshotItem[];
  recentlyKnown: LearningSnapshotItem[];
  recentlyIntroduced: LearningSnapshotItem[];
}

const effectiveStatusSql = sql<MasteryStatus>`coalesce(${masteryItem.statusOverride}, ${masteryItem.status})`;

function productionKeysOnly() {
  return and(
    notLike(masteryItem.key, "listening:%"),
    notLike(masteryItem.key, "dictation:%"),
  );
}

/**
 * Build a global learning-only projection directly from the structured
 * mastery ledger.  This is intentionally independent of turn/conversation
 * storage so a profile refresh cannot create a cross-conversation transcript
 * channel.
 */
export async function loadMaintainerLearningSnapshot(
  targetLanguage?: string,
): Promise<MaintainerLearningSnapshot> {
  const scope = await ensureLegacyMasteryLanguageScope(targetLanguage);
  const [weak, recentlyKnown, introducedEvents] = await Promise.all([
    db
      .select({
        key: masteryItem.key,
        type: masteryItem.type,
        errorCount: masteryItem.errorCount,
        seenCount: masteryItem.seenCount,
        status: effectiveStatusSql,
        lastSeenAt: masteryItem.lastSeenAt,
      })
      .from(masteryItem)
      .where(
        and(
          masteryItemInScope(scope),
          sql`${effectiveStatusSql} <> 'known'`,
          productionKeysOnly(),
        ),
      )
      .orderBy(
        sql`(${masteryItem.errorCount} * 1.0 / (${masteryItem.seenCount} + 2)) DESC`,
        desc(masteryItem.lastSeenAt),
      )
      .limit(15),
    db
      .select({ key: masteryItem.key, type: masteryItem.type })
      .from(masteryItem)
      .where(
        and(
          masteryItemInScope(scope),
          sql`${effectiveStatusSql} = 'known'`,
          productionKeysOnly(),
        ),
      )
      .orderBy(desc(masteryItem.lastSeenAt))
      .limit(10),
    db
      .select({
        key: masteryItem.key,
        type: masteryItem.type,
        createdAt: masteryEvent.createdAt,
      })
      .from(masteryEvent)
      .innerJoin(masteryItem, masteryItemEventJoin())
      .where(
        and(
          masteryEventInScope(scope),
          masteryItemInScope(scope),
          eq(masteryEvent.kind, "introduced"),
          productionKeysOnly(),
        ),
      )
      .orderBy(desc(masteryEvent.createdAt))
      // Fetch extra rows before de-duplication: the same item may have several
      // exposure events close together.
      .limit(40),
  ]);

  const introduced = new Map<string, LearningSnapshotItem>();
  for (const row of introducedEvents) {
    if (!introduced.has(row.key)) {
      introduced.set(row.key, { key: row.key, type: row.type });
    }
    if (introduced.size >= 12) break;
  }

  return {
    weak,
    recentlyKnown,
    recentlyIntroduced: [...introduced.values()],
  };
}
