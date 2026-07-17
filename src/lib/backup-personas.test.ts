import { describe, expect, it } from "vitest";
import { parseBackupBundle } from "./backup";

function bundle(version: number) {
  return JSON.stringify({
    kind: "converloop.backup",
    version,
    exportedAt: 1,
    tables: { conversation: [], turn: [], mastery_item: [] },
    profileMd: null,
    personaMemories: { maya: "# Relationship memory" },
    settings: {},
  });
}

describe("persona backup format", () => {
  it("continues to accept v1 backups", () => {
    expect(parseBackupBundle(bundle(1)).summary).toMatchObject({
      conversations: 0,
      turns: 0,
    });
  });

  it("decodes old v2 relationship-memory fields for migration compatibility", () => {
    expect(parseBackupBundle(bundle(2)).bundle.personaMemories).toEqual({
      maya: "# Relationship memory",
    });
  });

  it("rejects a newer backup version", () => {
    expect(() => parseBackupBundle(bundle(3))).toThrow(
      "newer than this app understands",
    );
  });

  it("accepts an iOS portable backup and maps the shared learning data", () => {
    const portable = JSON.stringify({
      kind: "converloop.portable-backup",
      version: 1,
      exportedAt: "2026-07-17T08:00:00Z",
      source: { platform: "ios", appVersion: "1.0" },
      data: {
        profile: {
          id: "profile-1",
          profileMarkdown: "# Learner",
          nativeLanguage: "Chinese",
          targetLanguage: "English",
          level: "B1",
        },
        conversations: [
          {
            id: "conversation-1",
            title: "From iPhone",
            createdAt: "2026-07-17T08:00:00Z",
            updatedAt: "2026-07-17T08:00:00Z",
            kind: "practice",
            pinned: true,
          },
        ],
        turns: [
          {
            id: "turn-1",
            createdAt: "2026-07-17T08:00:00Z",
            conversationID: "conversation-1",
            userInput: "I buyed a book",
            reply: "I bought a book.",
            explainCount: 0,
            bilingualCount: 0,
            excludeFromContext: false,
          },
        ],
        masteryItems: [],
        masteryEvents: [],
        personas: [],
        participants: [],
        messages: [],
        projects: [],
      },
      extensions: {},
    });

    const parsed = parseBackupBundle(portable);

    expect(parsed.summary).toMatchObject({ conversations: 1, turns: 1 });
    expect(parsed.summary).toMatchObject({
      sourcePlatform: "ios",
      restoreScope: "portable",
    });
    expect(parsed.bundle.restoreScope).toBe("portable");
    expect(parsed.bundle.tables.conversation[0]).toMatchObject({
      id: "conversation-1",
      title: "From iPhone",
      pinned: 1,
    });
    expect(parsed.bundle.tables.turn[0]).toMatchObject({
      id: "turn-1",
      conversationId: "conversation-1",
      reply: "I bought a book.",
    });
    expect(parsed.bundle.profileMd).toContain("# Learner Profile");
    expect(parsed.bundle.profileMd).toContain("## Learning goals");
  });
});
