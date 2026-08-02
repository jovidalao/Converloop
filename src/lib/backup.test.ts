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
  let desktopRuntime = false;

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
    invoke: vi.fn(async () => undefined),
    isDesktopRuntime: vi.fn(() => desktopRuntime),
    setDesktopRuntime(value: boolean) {
      desktopRuntime = value;
    },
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
vi.mock("../native", () => ({
  invoke: mocks.invoke,
  isDesktopRuntime: mocks.isDesktopRuntime,
}));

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
  mocks.invoke.mockClear();
  mocks.isDesktopRuntime.mockClear();
  mocks.setDesktopRuntime(false);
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
    expect(bundle.tables.conversation[0].targetLanguage).toBe("en");
    expect(bundle.tables.mastery_item[0]).toMatchObject({
      key: "grammar:polite_requests",
      targetLanguage: "en",
      status: "learning",
    });
    expect(bundle.tables.mastery_event[0]).toMatchObject({
      key: "grammar:polite_requests",
      targetLanguage: "en",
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

  it("rejects an event outside the portable profile target language", () => {
    const value = fixtureCopy();
    const data = value.data as {
      masteryItems: Record<string, unknown>[];
      masteryEvents: Record<string, unknown>[];
    };
    data.masteryItems[0].targetLanguage = "en";
    data.masteryEvents[0].targetLanguage = "es";

    expect(() => parseBackupBundle(JSON.stringify(value))).toThrow(
      'must match data.profile.targetLanguage scope "en"',
    );
  });

  it("rejects mastery items outside the profile scope and keeps keys globally unique", () => {
    const value = fixtureCopy();
    const data = value.data as {
      masteryItems: Record<string, unknown>[];
    };
    data.masteryItems[0].targetLanguage = "en";
    data.masteryItems.push({
      ...data.masteryItems[0],
      id: "spanish-duplicate-id",
      targetLanguage: "es",
    });

    expect(() => parseBackupBundle(JSON.stringify(value))).toThrow(
      'must match data.profile.targetLanguage scope "en"',
    );
  });

  it("round-trips an early-v1 custom profile language through a private-use scope", () => {
    const value = fixtureCopy();
    const data = value.data as {
      profile: Record<string, unknown>;
      masteryItems: Record<string, unknown>[];
      masteryEvents: Record<string, unknown>[];
    };
    data.profile.targetLanguage = "Elvish Language";
    delete data.masteryItems[0].targetLanguage;
    delete data.masteryEvents[0].targetLanguage;

    const { bundle } = parseBackupBundle(JSON.stringify(value));
    const itemScope = bundle.tables.mastery_item[0].targetLanguage;
    expect(itemScope).toMatch(/^x-(?:[a-z0-9]{1,8}-?)+$/);
    expect(bundle.tables.mastery_event[0].targetLanguage).toBe(itemScope);
  });
});

describe("portable restore", () => {
  it("delegates desktop table replacement to one native transaction", async () => {
    mocks.setDesktopRuntime(true);
    const { bundle } = parseBackupBundle(JSON.stringify(iosFixture));

    await importBackupBundle(bundle);

    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith("restore_backup_tables", {
      plan: expect.arrayContaining([
        expect.objectContaining({ name: "conversation" }),
        expect.objectContaining({ name: "turn" }),
        expect.objectContaining({ name: "mastery_item" }),
        expect.objectContaining({ name: "mastery_event" }),
      ]),
    });
    expect(mocks.db.delete).not.toHaveBeenCalled();
  });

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

  it("uses the iOS profile language when local config and mastery scopes are absent", async () => {
    const value = fixtureCopy();
    const data = value.data as {
      profile: Record<string, unknown>;
      masteryItems: Record<string, unknown>[];
      masteryEvents: Record<string, unknown>[];
    };
    data.profile.targetLanguage = "Spanish";
    // This is the real early-v1 compatibility shape: no per-row scope.
    delete data.masteryItems[0].targetLanguage;
    delete data.masteryEvents[0].targetLanguage;

    const { bundle } = parseBackupBundle(JSON.stringify(value));
    await importBackupBundle(bundle);

    expect(
      JSON.parse(localStorage.getItem("lang-agent.config") ?? "{}"),
    ).toMatchObject({ targetLanguage: "Spanish" });
    expect(mocks.tableRows.get(masteryItem)?.[0]?.targetLanguage).toBe("es");
    expect(mocks.tableRows.get(masteryEvent)?.[0]?.targetLanguage).toBe("es");
  });

  it("ignores an incomplete desktop extension without clearing local desktop assets", async () => {
    const value = fixtureCopy();
    const data = value.data as { profile: Record<string, unknown> };
    data.profile.targetLanguage = "Spanish";
    (value.source as Record<string, unknown>).platform = "macos";
    (value.extensions as Record<string, unknown>).desktopBackupV2 = {
      kind: "converloop.backup",
      version: 2,
      exportedAt: 1_722_124_300_000,
      profileMd: "# Learner Profile\n",
      settings: {},
      tables: {
        mastery_item: [
          {
            id: "desktop-unscoped-item",
            type: "grammar",
            key: "grammar:present_tense",
            label: "Present tense",
            status: "learning",
            statusOverride: null,
            statusOverrideAt: null,
            statusOverrideReason: null,
            seenCount: 1,
            errorCount: 0,
            lastSeenAt: 1_722_124_300_000,
            lastRetrievedAt: null,
            example: null,
            notes: null,
          },
        ],
        mastery_event: [],
      },
    };

    mocks.tableRows.set(learningProject, [
      { id: "local-project", title: "Keep this local project" },
    ]);
    localStorage.setItem(
      "customPromptMacros",
      JSON.stringify([{ name: "local", template: "keep me" }]),
    );

    const { bundle } = parseBackupBundle(JSON.stringify(value));
    expect(bundle.restoreScope).toBe("portable");
    await importBackupBundle(bundle);

    expect(
      JSON.parse(localStorage.getItem("lang-agent.config") ?? "{}"),
    ).toMatchObject({ targetLanguage: "Spanish" });
    expect(mocks.tableRows.get(masteryItem)?.[0]?.targetLanguage).toBe("es");
    expect(mocks.tableRows.get(masteryItem)?.[0]?.id).not.toBe(
      "desktop-unscoped-item",
    );
    expect(mocks.tableRows.get(learningProject)).toEqual([
      { id: "local-project", title: "Keep this local project" },
    ]);
    expect(
      JSON.parse(localStorage.getItem("customPromptMacros") ?? "[]"),
    ).toEqual([{ name: "local", template: "keep me" }]);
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
    localStorage.setItem(
      "customPromptMacros",
      JSON.stringify([{ name: "review", template: "learner-owned macro" }]),
    );
    localStorage.setItem(
      "lang-agent.playback-sentence-exclusions:v1",
      JSON.stringify({ version: 1, keys: ["playback:v1:abc123"] }),
    );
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
    expect(native.settings).toEqual({
      customPromptMacros: JSON.stringify([
        { name: "review", template: "learner-owned macro" },
      ]),
      "lang-agent.playback-sentence-exclusions:v1": JSON.stringify({
        version: 1,
        keys: ["playback:v1:abc123"],
      }),
    });
    expect(native.tables.agent_job).toEqual([]);
    expect(native.tables.app_state).toEqual([
      { key: "dictation-review:progress:v3", value: "{}", updatedAt: 1 },
    ]);
    expect(json).not.toContain("private prompt");
    expect(json).not.toContain("private reply");
    expect(json).not.toContain("private cache");
    expect(json).not.toContain("device config");
  });

  it("restores desktop assets without replacing device/provider settings", async () => {
    localStorage.setItem(
      "lang-agent.config",
      JSON.stringify({
        nativeLanguage: "Simplified Chinese",
        targetLanguage: "English",
        level: "B1",
        providerType: "openai",
        providers: { openai: { model: "backup-model" } },
      }),
    );
    localStorage.setItem("lang-agent-theme", "backup-theme");
    localStorage.setItem(
      "customPromptMacros",
      JSON.stringify([{ name: "saved", template: "saved asset" }]),
    );
    localStorage.setItem(
      "lang-agent.playback-sentence-exclusions:v1",
      JSON.stringify({ version: 1, keys: ["playback:v1:saved"] }),
    );
    const { json } = await buildBackupBundle();
    const { bundle } = parseBackupBundle(json);

    localStorage.setItem(
      "lang-agent.config",
      JSON.stringify({
        nativeLanguage: "French",
        targetLanguage: "Spanish",
        level: "A2",
        providerType: "anthropic",
        providers: { anthropic: { model: "current-device-model" } },
      }),
    );
    localStorage.setItem("lang-agent-theme", "current-device-theme");
    localStorage.setItem(
      "customPromptMacros",
      JSON.stringify([{ name: "current", template: "replace me" }]),
    );
    localStorage.removeItem("lang-agent.playback-sentence-exclusions:v1");

    await importBackupBundle(bundle);

    expect(
      JSON.parse(localStorage.getItem("lang-agent.config") ?? "{}"),
    ).toMatchObject({
      nativeLanguage: "Simplified Chinese",
      targetLanguage: "English",
      level: "B1",
      providerType: "anthropic",
      providers: { anthropic: { model: "current-device-model" } },
    });
    expect(localStorage.getItem("lang-agent-theme")).toBe(
      "current-device-theme",
    );
    expect(
      JSON.parse(localStorage.getItem("customPromptMacros") ?? "[]"),
    ).toEqual([{ name: "saved", template: "saved asset" }]);
    expect(
      JSON.parse(
        localStorage.getItem("lang-agent.playback-sentence-exclusions:v1") ??
          "{}",
      ),
    ).toEqual({ version: 1, keys: ["playback:v1:saved"] });
  });

  it("keeps canonical core authoritative over a hostile complete desktop extension", async () => {
    localStorage.setItem(
      "lang-agent.config",
      JSON.stringify({
        nativeLanguage: "Simplified Chinese",
        targetLanguage: "English",
        level: "B1",
      }),
    );
    const common = {
      type: "grammar",
      key: "grammar:present_tense",
      status: "learning",
      statusOverride: null,
      statusOverrideAt: null,
      statusOverrideReason: null,
      seenCount: 1,
      errorCount: 0,
      lastSeenAt: 1_700_000_000_000,
      lastRetrievedAt: null,
      example: null,
      notes: null,
    };
    mocks.tableRows.set(masteryItem, [
      {
        ...common,
        id: "canonical-english-item",
        targetLanguage: "en",
        label: "Canonical English label",
      },
      {
        ...common,
        id: "supplemental-spanish-item",
        targetLanguage: "es",
        label: "Spanish label",
      },
    ]);
    mocks.tableRows.set(conversation, [
      {
        id: "canonical-conversation",
        title: "Canonical title",
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
        kind: "practice",
        pinned: 0,
      },
    ]);

    const { json } = await buildBackupBundle();
    const hostile = JSON.parse(json) as {
      extensions: {
        desktopBackupV2: {
          tables: Record<string, Record<string, unknown>[]>;
        };
      };
    };
    const extensionTables = hostile.extensions.desktopBackupV2.tables;
    const extensionEnglish = extensionTables.mastery_item.find(
      (row) => row.targetLanguage === "en",
    );
    if (!extensionEnglish) throw new Error("missing English extension fixture");
    extensionEnglish.label = "HOSTILE OVERRIDE";
    extensionTables.mastery_item.push({
      ...extensionEnglish,
      id: "hostile-extra-english-item",
      key: "grammar:hostile_only",
    });
    extensionTables.conversation[0].title = "HOSTILE TITLE";
    extensionTables.conversation[0].targetLanguage = "es";

    const { bundle } = parseBackupBundle(JSON.stringify(hostile));
    expect(bundle.restoreScope).toBe("full");
    expect(
      bundle.tables.mastery_item.filter((row) => row.targetLanguage === "en"),
    ).toEqual([
      expect.objectContaining({
        id: "canonical-english-item",
        key: "grammar:present_tense",
        label: "Canonical English label",
      }),
    ]);
    expect(bundle.tables.mastery_item).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "supplemental-spanish-item",
          targetLanguage: "es",
        }),
      ]),
    );
    expect(bundle.tables.conversation[0].title).toBe("Canonical title");
    expect(bundle.tables.conversation[0].targetLanguage).toBe("en");
  });

  it("round-trips English and Spanish conversation scopes through canonical merge and restore", async () => {
    localStorage.setItem(
      "lang-agent.config",
      JSON.stringify({
        nativeLanguage: "Simplified Chinese",
        targetLanguage: "English",
        level: "B1",
      }),
    );
    const common = {
      title: "Practice",
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      kind: "practice",
      learningAgentId: null,
      summary: null,
      summaryThroughId: null,
      parentConversationId: null,
      branchSourceTurnId: null,
      branchKind: null,
      agentModifiersJson: null,
      pinned: 0,
    };
    mocks.tableRows.set(conversation, [
      { ...common, id: "english-conversation", targetLanguage: "en" },
      { ...common, id: "spanish-conversation", targetLanguage: "es" },
    ]);

    const { json } = await buildBackupBundle();
    const exported = JSON.parse(json) as {
      data: { conversations: Record<string, unknown>[] };
    };
    expect(
      exported.data.conversations.map((row) => [row.id, row.targetLanguage]),
    ).toEqual([
      ["english-conversation", "en"],
      ["spanish-conversation", "es"],
    ]);

    const { bundle } = parseBackupBundle(json);
    expect(bundle.restoreScope).toBe("full");
    expect(
      bundle.tables.conversation.map((row) => [row.id, row.targetLanguage]),
    ).toEqual([
      ["english-conversation", "en"],
      ["spanish-conversation", "es"],
    ]);

    mocks.tableRows.set(conversation, [
      { ...common, id: "old-local-conversation", targetLanguage: "fr" },
    ]);
    await importBackupBundle(bundle);
    expect(
      mocks.tableRows
        .get(conversation)
        ?.map((row) => [row.id, row.targetLanguage]),
    ).toEqual([
      ["english-conversation", "en"],
      ["spanish-conversation", "es"],
    ]);
  });

  it("exports only the profile language canonically and preserves every scope in the desktop extension", async () => {
    localStorage.setItem(
      "lang-agent.config",
      JSON.stringify({
        nativeLanguage: "Simplified Chinese",
        targetLanguage: "English",
        level: "B1",
      }),
    );
    const common = {
      type: "grammar",
      key: "grammar:present_tense",
      label: "Present tense",
      status: "learning",
      statusOverride: null,
      statusOverrideAt: null,
      statusOverrideReason: null,
      seenCount: 1,
      errorCount: 0,
      lastSeenAt: 1_700_000_000_000,
      lastRetrievedAt: null,
      example: null,
      notes: null,
    };
    mocks.tableRows.set(masteryItem, [
      { ...common, id: "english-item", targetLanguage: "en" },
      { ...common, id: "spanish-item", targetLanguage: "es" },
    ]);
    mocks.tableRows.set(masteryEvent, []);

    const { json } = await buildBackupBundle();
    const exported = JSON.parse(json) as {
      data: { masteryItems: Record<string, unknown>[] };
      extensions: {
        desktopBackupV2: {
          tables: { mastery_item: Record<string, unknown>[] };
        };
      };
    };

    expect(exported.data.masteryItems).toHaveLength(1);
    expect(exported.data.masteryItems[0]).toMatchObject({
      id: "english-item",
      key: "grammar:present_tense",
      targetLanguage: "en",
    });
    expect(
      exported.extensions.desktopBackupV2.tables.mastery_item.map(
        (row) => row.targetLanguage,
      ),
    ).toEqual(["en", "es"]);
  });
});
