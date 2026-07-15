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

  it("accepts v2 backups containing persona memories", () => {
    expect(parseBackupBundle(bundle(2)).bundle.personaMemories).toEqual({
      maya: "# Relationship memory",
    });
  });

  it("rejects a newer backup version", () => {
    expect(() => parseBackupBundle(bundle(3))).toThrow(
      "newer than this app understands",
    );
  });
});
