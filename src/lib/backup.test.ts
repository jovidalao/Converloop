import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  agentJob,
  appState,
  conversation,
  learningProject,
  masteryEvent,
  masteryItem,
  turn,
} from "../db/schema";
import iosFixture from "./fixtures/ios-portable-backup-v1.json";

const mocks = vi.hoisted(() => {
  const tableRows = new Map<unknown, Record<string, unknown>[]>();
  let profile: string | null = null;
  let failInsertFor: unknown = null;

  const db = {
    select: vi.fn(() => ({
      from: vi.fn(async (table: unknown) =>
        structuredClone(tableRows.get(table) ?? []),
      ),
    })),
    delete: vi.fn(async (table: unknown) => {
      tableRows.set(table, []);
    }),
    insert: vi.fn((table: unknown) => ({
      values: vi.fn(async (rows: Record<string, unknown>[]) => {
        if (failInsertFor === table) {
          failInsertFor = null;
          throw new Error("simulated insert failure");
        }
        tableRows.set(table, [
          ...(tableRows.get(table) ?? []),
          ...structuredClone(rows),
        ]);
      }),
    })),
  };

  return {
    db,
    tableRows,
    readProfileRaw: vi.fn(async () => profile),
    writeProfile: vi.fn(async (value: string) => {
      profile = value;
    }),
    setProfile(value: string | null) {
      profile = value;
    },
    failNextInsert(table: unknown) {
      failInsertFor = table;
    },
    resetFailure() {
      failInsertFor = null;
    },
  };
});

vi.mock("../db/client", () => ({ db: mocks.db }));
vi.mock("../profile/profile", () => ({
  readProfileRaw: mocks.readProfileRaw,
  writeProfile: mocks.writeProfile,
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import {
  buildBackupBundle,
  importBackupBundle,
  parseBackupBundle,
} from "./backup";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear() {
      values.clear();
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    key(index: number) {
      return [...values.keys()][index] ?? null;
    },
    removeItem(key: string) {
      values.delete(key);
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
  };
}

function fixtureCopy(): Record<string, unknown> {
  return structuredClone(iosFixture) as Record<string, unknown>;
}

beforeEach(() => {
  mocks.tableRows.clear();
  mocks.db.select.mockClear();
  mocks.db.delete.mockClear();
  mocks.db.insert.mockClear();
  mocks.readProfileRaw.mockClear();
  mocks.writeProfile.mockClear();
  mocks.setProfile(null);
  mocks.resetFailure();
  vi.stubGlobal("localStorage", memoryStorage());
});

describe("portable backup validation", () => {
  it("accepts the current iOS five-collection shape without legacy arrays", () => {
    const { bundle, summary } = parseBackupBundle(JSON.stringify(iosFixture));

    expect(summary).toMatchObject({
      sourcePlatform: "ios",
      restoreScope: "portable",
      conversations: 1,
      turns: 1,
      masteryItems: 1,
    });
    expect(bundle.tables.learning_project).toBeUndefined();
    expect(bundle.tables.mastery_item[0]).toMatchObject({
      key: "grammar:polite_requests",
      status: "learning",
    });
    expect(bundle.preserveDeviceSettings).toBe(true);
  });

  it.each([
    {
      name: "dangling turn",
      mutate(value: Record<string, unknown>) {
        const data = value.data as { turns: Record<string, unknown>[] };
        data.turns[0].conversationID = "missing-conversation";
      },
      message: "data.turns.0.conversationID",
    },
    {
      name: "unknown enum",
      mutate(value: Record<string, unknown>) {
        const data = value.data as { masteryItems: Record<string, unknown>[] };
        data.masteryItems[0].status = "almost-there";
      },
      message: "data.masteryItems.0.status",
    },
    {
      name: "unstable mastery key",
      mutate(value: Record<string, unknown>) {
        const data = value.data as { masteryItems: Record<string, unknown>[] };
        data.masteryItems[0].key = "Polite requests";
      },
      message: "data.masteryItems.0.key",
    },
  ])("rejects $name with a readable path before restore", ({
    mutate,
    message,
  }) => {
    const value = fixtureCopy();
    mutate(value);
    expect(() => parseBackupBundle(JSON.stringify(value))).toThrow(message);
  });
});

describe("portable restore", () => {
  it("replaces shared learning data while preserving device settings and desktop-only projects", async () => {
    const originalConfig = {
      providerType: "openai",
      providers: {
        openai: { baseUrl: "http://localhost:1234", model: "local-model" },
      },
      nativeLanguage: "French",
      targetLanguage: "Spanish",
      level: "A2",
      autoBilingual: true,
    };
    localStorage.setItem("lang-agent.config", JSON.stringify(originalConfig));
    localStorage.setItem("lang-agent.stt", "device-stt");
    localStorage.setItem("lang-agent.tts", "device-tts");
    localStorage.setItem("lang-agent-theme", "dark");
    localStorage.setItem("lang-agent.keybindings", "device-shortcuts");

    mocks.tableRows.set(learningProject, [
      { id: "desktop-project", title: "Desktop-only project" },
    ]);
    mocks.tableRows.set(conversation, [
      {
        id: "old-conversation",
        title: "Old",
        kind: "practice",
      },
    ]);

    const { bundle } = parseBackupBundle(JSON.stringify(iosFixture));
    await importBackupBundle(bundle);

    const restoredConfig = JSON.parse(
      localStorage.getItem("lang-agent.config") ?? "{}",
    ) as Record<string, unknown>;
    expect(restoredConfig).toMatchObject({
      providerType: "openai",
      providers: originalConfig.providers,
      nativeLanguage: "Simplified Chinese",
      targetLanguage: "English",
      level: "B1",
      autoBilingual: true,
    });
    expect(localStorage.getItem("lang-agent.stt")).toBe("device-stt");
    expect(localStorage.getItem("lang-agent.tts")).toBe("device-tts");
    expect(localStorage.getItem("lang-agent-theme")).toBe("dark");
    expect(localStorage.getItem("lang-agent.keybindings")).toBe(
      "device-shortcuts",
    );
    expect(mocks.tableRows.get(learningProject)).toEqual([
      { id: "desktop-project", title: "Desktop-only project" },
    ]);
    expect(mocks.tableRows.get(conversation)?.[0]?.id).toBe(
      "7C4E122B-6256-4A59-A110-79D23EF21724",
    );
  });

  it("restores the previous tables if a write fails midway", async () => {
    const oldConversation = {
      id: "old-conversation",
      title: "Old",
      kind: "practice",
    };
    const oldTurn = {
      id: "old-turn",
      conversationId: "old-conversation",
      userInput: "old input",
      reply: "old reply",
    };
    const oldItem = {
      id: "old-item",
      type: "grammar",
      key: "grammar:old_item",
      label: "Old item",
      status: "learning",
      seenCount: 1,
      errorCount: 0,
    };
    const oldEvent = {
      id: "old-event",
      key: "grammar:old_item",
      label: "Old item",
      type: "grammar",
      kind: "introduced",
      source: "tutor",
    };
    mocks.tableRows.set(conversation, [oldConversation]);
    mocks.tableRows.set(turn, [oldTurn]);
    mocks.tableRows.set(masteryItem, [oldItem]);
    mocks.tableRows.set(masteryEvent, [oldEvent]);
    mocks.failNextInsert(turn);

    const { bundle } = parseBackupBundle(JSON.stringify(iosFixture));
    await expect(importBackupBundle(bundle)).rejects.toThrow(
      "the previous data was restored",
    );

    expect(mocks.tableRows.get(conversation)).toEqual([oldConversation]);
    expect(mocks.tableRows.get(turn)).toEqual([oldTurn]);
    expect(mocks.tableRows.get(masteryItem)).toEqual([oldItem]);
    expect(mocks.tableRows.get(masteryEvent)).toEqual([oldEvent]);
  });
});

describe("desktop extension privacy", () => {
  it("omits job bodies, cache/diagnostic app state, and device settings", async () => {
    localStorage.setItem(
      "lang-agent.config",
      JSON.stringify({
        nativeLanguage: "Simplified Chinese",
        targetLanguage: "English",
        level: "B1",
        providerType: "openai",
      }),
    );
    localStorage.setItem("lang-agent-theme", "dark");
    mocks.tableRows.set(agentJob, [
      {
        id: "job-1",
        inputJson: JSON.stringify({ prompt: "private prompt" }),
        outputJson: JSON.stringify({ reply: "private reply" }),
      },
    ]);
    mocks.tableRows.set(appState, [
      { key: "conversationTopics", value: "private cache", updatedAt: 1 },
      {
        key: "lang-agent.settingsMirror",
        value: "device config",
        updatedAt: 1,
      },
      { key: "dictation-review:progress:v3", value: "{}", updatedAt: 1 },
    ]);

    const { json } = await buildBackupBundle();
    const exported = JSON.parse(json) as {
      data: Record<string, unknown>;
      extensions: {
        desktopBackupV2: {
          settings: Record<string, string>;
          tables: Record<string, Record<string, unknown>[]>;
        };
      };
    };
    const native = exported.extensions.desktopBackupV2;

    expect(exported.data).not.toHaveProperty("personas");
    expect(exported.data).not.toHaveProperty("participants");
    expect(exported.data).not.toHaveProperty("messages");
    expect(exported.data).not.toHaveProperty("projects");
    expect(native.settings).toEqual({});
    expect(native.tables.agent_job).toEqual([]);
    expect(native.tables.app_state).toEqual([
      { key: "dictation-review:progress:v3", value: "{}", updatedAt: 1 },
    ]);
    expect(json).not.toContain("private prompt");
    expect(json).not.toContain("private reply");
    expect(json).not.toContain("private cache");
    expect(json).not.toContain("device config");
  });
});
