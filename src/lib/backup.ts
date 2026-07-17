import { invoke } from "@tauri-apps/api/core";
import { db } from "../db/client";
import { ensureBuiltInPersonaAgents } from "../db/persona-agents";
import { backfillLegacyPersonaChat } from "../db/persona-chat";
import {
  agentJob,
  appState,
  chatMessage,
  conversation,
  conversationParticipant,
  learningAgent,
  learningProject,
  masteryEvent,
  masteryItem,
  memoryProposal,
  personaAgent,
  turn,
  turnAnnotation,
} from "../db/schema";
import {
  deletePersonaMemory,
  listPersonaMemoryIds,
  readPersonaMemory,
  restorePersonaMemory,
} from "../persona/memory";
import { readProfileRaw, writeProfile } from "../profile/profile";

// One-file learning-data backup: every SQLite table + the Markdown profile +
// the mirrored user settings, as a single human-readable JSON bundle. Secrets
// (API keys, OAuth tokens) are device-bound encrypted and deliberately NOT
// exported. Import is a full replace — restore semantics, confirmed by the UI.

const BACKUP_VERSION = 2;
const LEGACY_BACKUP_KIND = "lang-agent.backup";
const BACKUP_KIND = "converloop.backup";
const PORTABLE_BACKUP_KIND = "converloop.portable-backup";
const PORTABLE_BACKUP_VERSION = 1;

// Tables in the bundle, keyed by their SQL names. Insert order doesn't matter
// (no FK constraints); rows round-trip through Drizzle's camelCase shape.
const TABLES = {
  mastery_item: masteryItem,
  mastery_event: masteryEvent,
  conversation: conversation,
  turn: turn,
  persona_agent: personaAgent,
  conversation_participant: conversationParticipant,
  chat_message: chatMessage,
  learning_agent: learningAgent,
  turn_annotation: turnAnnotation,
  memory_proposal: memoryProposal,
  agent_job: agentJob,
  learning_project: learningProject,
  app_state: appState,
} as const;

type TableName = keyof typeof TABLES;

// Settings keys included in the bundle (same set the durability mirror tracks).
const SETTINGS_KEYS = [
  "lang-agent.config",
  "lang-agent.tts",
  "lang-agent.stt",
  "lang-agent.keybindings",
  "lang-agent-locale",
  "lang-agent-theme",
  "lang-agent-accent",
  "lang-agent-glass",
  "promptMacroOverrides",
  "customPromptMacros",
  "disabledAgents",
  "hiddenAgents",
  "builtinAgentOverrides",
] as const;

interface BackupBundle {
  kind: typeof BACKUP_KIND | typeof LEGACY_BACKUP_KIND;
  version: number;
  exportedAt: number;
  tables: Record<string, Record<string, unknown>[]>;
  profileMd: string | null;
  personaMemories?: Record<string, string>;
  settings: Record<string, string>;
  /** Runtime-only restore intent; never serialized into native backups. */
  restoreScope?: "full" | "portable";
}

interface PortableBackupEnvelope {
  kind: typeof PORTABLE_BACKUP_KIND;
  version: number;
  exportedAt: string;
  source: {
    platform: "macos" | "windows" | "linux" | "ios";
    appVersion?: string | null;
  };
  data: {
    profile: Record<string, unknown> | null;
    conversations: Record<string, unknown>[];
    turns: Record<string, unknown>[];
    masteryItems: Record<string, unknown>[];
    masteryEvents: Record<string, unknown>[];
    personas: Record<string, unknown>[];
    participants: Record<string, unknown>[];
    messages: Record<string, unknown>[];
    projects: Record<string, unknown>[];
  };
  extensions: {
    desktopBackupV2?: BackupBundle;
    [key: string]: unknown;
  };
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function numberValue(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function boolValue(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function isoDate(value: unknown, fallback = Date.now()): string {
  const milliseconds =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Date.parse(value)
        : fallback;
  return new Date(
    Number.isFinite(milliseconds) ? milliseconds : fallback,
  ).toISOString();
}

function timestamp(value: unknown, fallback = Date.now()): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return {};
  try {
    return objectValue(JSON.parse(value));
  } catch {
    return {};
  }
}

function desktopPlatform(): "macos" | "windows" | "linux" {
  if (typeof navigator !== "undefined") {
    const source = `${navigator.platform} ${navigator.userAgent}`.toLowerCase();
    if (source.includes("win")) return "windows";
    if (source.includes("linux")) return "linux";
  }
  return "macos";
}

function portableDataFromLegacy(
  bundle: BackupBundle,
): PortableBackupEnvelope["data"] {
  const config = parseJsonObject(bundle.settings["lang-agent.config"]);
  const profile =
    typeof bundle.profileMd === "string" || Object.keys(config).length > 0
      ? {
          id: "learner-profile",
          nativeLanguage: stringValue(
            config.nativeLanguage,
            "Simplified Chinese",
          ),
          targetLanguage: stringValue(config.targetLanguage, "English"),
          level: stringValue(config.level, "B1"),
          profileMarkdown: bundle.profileMd ?? "",
          createdAt: isoDate(bundle.exportedAt),
          updatedAt: isoDate(bundle.exportedAt),
        }
      : null;
  const conversations = (bundle.tables.conversation ?? []).map((row) => ({
    id: stringValue(row.id),
    title: stringValue(row.title, "Conversation"),
    createdAt: isoDate(row.createdAt, bundle.exportedAt),
    updatedAt: isoDate(row.updatedAt, bundle.exportedAt),
    kind: stringValue(row.kind, "practice"),
    learningAgentID: optionalString(row.learningAgentId),
    summary: optionalString(row.summary),
    summaryThroughTurnID: optionalString(row.summaryThroughId),
    parentConversationID: optionalString(row.parentConversationId),
    branchSourceTurnID: optionalString(row.branchSourceTurnId),
    branchKind: optionalString(row.branchKind),
    agentModifiersJSON: optionalString(row.agentModifiersJson),
    recommendationID: null,
    pinned: numberValue(row.pinned) === 1,
    chatMode: null,
  }));
  const conversationIds = new Set(conversations.map((row) => row.id));
  const turns = (bundle.tables.turn ?? [])
    .filter(
      (row) =>
        typeof row.conversationId === "string" &&
        conversationIds.has(row.conversationId),
    )
    .map((row) => ({
      id: stringValue(row.id),
      createdAt: isoDate(row.createdAt, bundle.exportedAt),
      conversationID: stringValue(row.conversationId),
      userInput: stringValue(row.userInput),
      displayText: optionalString(row.displayText),
      origin: "user_authored",
      recommendationID: null,
      reply: stringValue(row.reply),
      analysisJSON: optionalString(row.analysisJson),
      explainCount: numberValue(row.explainCount),
      explainText: null,
      bilingualCount: numberValue(row.bilingualCount),
      bilingualJSON: null,
      excludeFromContext: numberValue(row.excludeFromContext) === 1,
    }));
  const masteryItems = (bundle.tables.mastery_item ?? []).map((row) => ({
    id: stringValue(row.id),
    type: stringValue(row.type, "other"),
    key: stringValue(row.key),
    label: stringValue(row.label),
    status: stringValue(row.status, "learning"),
    seenCount: numberValue(row.seenCount),
    errorCount: numberValue(row.errorCount),
    lastSeenAt: isoDate(row.lastSeenAt, bundle.exportedAt),
    example: optionalString(row.example),
    notes: optionalString(row.notes),
  }));
  const masteryEvents = (bundle.tables.mastery_event ?? []).map((row) => ({
    id: stringValue(row.id),
    createdAt: isoDate(row.createdAt, bundle.exportedAt),
    turnID: optionalString(row.turnId),
    key: stringValue(row.key),
    label: stringValue(row.label),
    type: stringValue(row.type, "other"),
    kind: stringValue(row.kind, "seen"),
    source: stringValue(row.source, "tutor"),
    evidence: optionalString(row.evidence),
    note: optionalString(row.note),
    payloadJSON: optionalString(row.payloadJson),
  }));
  const personas = (bundle.tables.persona_agent ?? []).map((row) => ({
    id: stringValue(row.id),
    name: stringValue(row.name),
    avatarSymbol: stringValue(row.icon, "person.crop.circle"),
    avatarColor: stringValue(row.accent, "blue"),
    summary: stringValue(row.description),
    prompt: stringValue(row.prompt),
    accent: stringValue(row.accent),
    languageRegister: stringValue(row.register, "casual"),
    speakingRate: 1 + numberValue(row.speechRate) / 100,
    voiceOverridesJSON: JSON.stringify({
      edgeVoice: optionalString(row.edgeVoice),
      mimoVoice: optionalString(row.mimoVoice),
      conversationPace: stringValue(row.conversationPace, "balanced"),
    }),
    enabled: numberValue(row.enabled, 1) === 1,
    deletedAt: row.deletedAt == null ? null : isoDate(row.deletedAt),
    lastUsedAt: row.lastUsedAt == null ? null : isoDate(row.lastUsedAt),
    createdAt: isoDate(row.createdAt, bundle.exportedAt),
    updatedAt: isoDate(row.updatedAt, bundle.exportedAt),
  }));
  const participants = (bundle.tables.conversation_participant ?? []).map(
    (row) => {
      const snapshot = parseJsonObject(row.snapshotJson);
      const conversationID = stringValue(row.conversationId);
      const agentID = stringValue(row.personaAgentId);
      return {
        id: `${conversationID}:${agentID}`,
        conversationID,
        agentID,
        displayNameSnapshot: stringValue(snapshot.name, agentID),
        avatarSymbolSnapshot: stringValue(snapshot.icon, "person.crop.circle"),
        avatarColorSnapshot: stringValue(snapshot.accent, "blue"),
        position: numberValue(row.position),
        joinedAt: isoDate(row.joinedAt, bundle.exportedAt),
        leftAt: row.leftAt == null ? null : isoDate(row.leftAt),
        muted: numberValue(row.muted) === 1,
        lastRespondedAt: null,
      };
    },
  );
  const messages = (bundle.tables.chat_message ?? []).map((row) => ({
    id: stringValue(row.id),
    conversationID: stringValue(row.conversationId),
    turnID: optionalString(row.turnId),
    senderKind: stringValue(row.senderType, "user"),
    senderAgentID: optionalString(row.personaAgentId),
    content: stringValue(row.content),
    mentionedAgentIDsJSON: "[]",
    createdAt: isoDate(row.createdAt, bundle.exportedAt),
    sequence: numberValue(row.sortOrder),
    deliveryState: "complete",
  }));
  const projects = (bundle.tables.learning_project ?? []).map((row) => ({
    id: stringValue(row.id),
    title: stringValue(row.title),
    goal: stringValue(row.goal),
    status: stringValue(row.status, "active"),
    notes: optionalString(row.notesMd),
    sourcePrompt: optionalString(row.sourcePrompt),
    planMarkdown: stringValue(row.planMd),
    taskPlanJSON: optionalString(row.taskPlanJson),
    lessonAgentIDsJSON: stringValue(row.lessonAgentIdsJson, "[]"),
    completedLessonIDsJSON: stringValue(row.completedLessonIdsJson, "[]"),
    createdAt: isoDate(row.createdAt, bundle.exportedAt),
    updatedAt: isoDate(row.updatedAt, bundle.exportedAt),
  }));
  return {
    profile,
    conversations,
    turns,
    masteryItems,
    masteryEvents,
    personas,
    participants,
    messages,
    projects,
  };
}

function legacyBundleFromPortable(
  portable: PortableBackupEnvelope,
): BackupBundle {
  const now = timestamp(portable.exportedAt);
  const profile = objectValue(portable.data.profile);
  const validRegister = (value: unknown): "casual" | "neutral" | "formal" =>
    value === "formal" || value === "neutral" ? value : "casual";
  const tables: Record<string, Record<string, unknown>[]> = {
    mastery_item: portable.data.masteryItems.map((row) => ({
      id: stringValue(row.id),
      type: stringValue(row.type, "other"),
      key: stringValue(row.key),
      label: stringValue(row.label),
      status: stringValue(row.status, "learning"),
      seenCount: numberValue(row.seenCount),
      errorCount: numberValue(row.errorCount),
      lastSeenAt: timestamp(row.lastSeenAt, now),
      example: optionalString(row.example),
      notes: optionalString(row.notes),
    })),
    mastery_event: portable.data.masteryEvents.map((row) => ({
      id: stringValue(row.id),
      createdAt: timestamp(row.createdAt, now),
      turnId: optionalString(row.turnID),
      key: stringValue(row.key),
      label: stringValue(row.label),
      type: stringValue(row.type, "other"),
      kind: stringValue(row.kind, "seen"),
      source: ["tutor", "review", "manual"].includes(stringValue(row.source))
        ? stringValue(row.source)
        : "tutor",
      evidence: optionalString(row.evidence),
      note: optionalString(row.note),
      payloadJson: optionalString(row.payloadJSON),
    })),
    conversation: portable.data.conversations.map((row) => ({
      id: stringValue(row.id),
      title: stringValue(row.title, "Conversation"),
      createdAt: timestamp(row.createdAt, now),
      updatedAt: timestamp(row.updatedAt, now),
      kind:
        stringValue(row.kind) === "learning_agent"
          ? "learning_agent"
          : "practice",
      learningAgentId: optionalString(row.learningAgentID),
      summary: optionalString(row.summary),
      summaryThroughId: optionalString(row.summaryThroughTurnID),
      parentConversationId: optionalString(row.parentConversationID),
      branchSourceTurnId: optionalString(row.branchSourceTurnID),
      branchKind: optionalString(row.branchKind),
      agentModifiersJson: optionalString(row.agentModifiersJSON),
      pinned: boolValue(row.pinned) ? 1 : 0,
    })),
    turn: portable.data.turns.map((row) => ({
      id: stringValue(row.id),
      createdAt: timestamp(row.createdAt, now),
      userInput: stringValue(row.userInput),
      reply: stringValue(row.reply),
      analysisJson: optionalString(row.analysisJSON),
      conversationId: stringValue(row.conversationID),
      explainCount: numberValue(row.explainCount),
      bilingualCount: numberValue(row.bilingualCount),
      excludeFromContext: boolValue(row.excludeFromContext) ? 1 : 0,
      displayText: optionalString(row.displayText),
      copiedFromTurnId: null,
    })),
    persona_agent: portable.data.personas.map((row) => {
      const voices = parseJsonObject(row.voiceOverridesJSON);
      return {
        id: stringValue(row.id),
        name: stringValue(row.name),
        icon: stringValue(row.avatarSymbol, "person.crop.circle"),
        description: stringValue(row.summary),
        prompt: stringValue(row.prompt),
        accent: stringValue(row.accent),
        register: validRegister(row.languageRegister),
        conversationPace: stringValue(voices.conversationPace, "balanced"),
        edgeVoice: optionalString(voices.edgeVoice),
        mimoVoice: optionalString(voices.mimoVoice),
        speechRate: Math.round((numberValue(row.speakingRate, 1) - 1) * 100),
        enabled: boolValue(row.enabled, true) ? 1 : 0,
        builtIn: 0,
        deletedAt: row.deletedAt == null ? null : timestamp(row.deletedAt, now),
        createdAt: timestamp(row.createdAt, now),
        updatedAt: timestamp(row.updatedAt, now),
        lastUsedAt:
          row.lastUsedAt == null ? null : timestamp(row.lastUsedAt, now),
      };
    }),
    conversation_participant: portable.data.participants.map((row) => ({
      conversationId: stringValue(row.conversationID),
      personaAgentId: stringValue(row.agentID),
      position: numberValue(row.position),
      muted: boolValue(row.muted) ? 1 : 0,
      leftAt: row.leftAt == null ? null : timestamp(row.leftAt, now),
      snapshotJson: JSON.stringify({
        id: stringValue(row.agentID),
        name: stringValue(row.displayNameSnapshot),
        icon: stringValue(row.avatarSymbolSnapshot, "person.crop.circle"),
        description: "",
        prompt: "",
        accent: stringValue(row.avatarColorSnapshot),
        register: "casual",
        conversationPace: "balanced",
        edgeVoice: null,
        mimoVoice: null,
        speechRate: 0,
      }),
      memoryThroughMessageId: null,
      joinedAt: timestamp(row.joinedAt, now),
    })),
    chat_message: portable.data.messages
      .filter(
        (row) =>
          stringValue(row.senderKind) === "user" ||
          typeof row.senderAgentID === "string",
      )
      .map((row) => ({
        id: stringValue(row.id),
        conversationId: stringValue(row.conversationID),
        turnId: optionalString(row.turnID),
        senderType: stringValue(row.senderKind) === "user" ? "user" : "persona",
        personaAgentId: optionalString(row.senderAgentID),
        content: stringValue(row.content),
        displayText: null,
        excludeFromContext: 0,
        createdAt: timestamp(row.createdAt, now),
        sortOrder: numberValue(row.sequence),
      })),
    learning_agent: [],
    turn_annotation: [],
    memory_proposal: [],
    agent_job: [],
    learning_project: portable.data.projects.map((row) => ({
      id: stringValue(row.id),
      title: stringValue(row.title),
      goal: stringValue(row.goal),
      status: ["active", "completed", "archived"].includes(
        stringValue(row.status),
      )
        ? stringValue(row.status)
        : "active",
      planMd: stringValue(row.planMarkdown),
      notesMd: stringValue(row.notes),
      sourcePrompt: optionalString(row.sourcePrompt),
      taskPlanJson: optionalString(row.taskPlanJSON),
      lessonAgentIdsJson: stringValue(row.lessonAgentIDsJSON, "[]"),
      completedLessonIdsJson: stringValue(row.completedLessonIDsJSON, "[]"),
      createdAt: timestamp(row.createdAt, now),
      updatedAt: timestamp(row.updatedAt, now),
    })),
    app_state: [],
  };
  return {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: now,
    tables,
    profileMd:
      typeof profile.profileMarkdown === "string"
        ? profile.profileMarkdown
        : null,
    settings: {},
    restoreScope: "portable",
  };
}

function withoutRetiredPronunciationData(
  name: string,
  rows: Record<string, unknown>[],
): Record<string, unknown>[] {
  if (name === "turn_annotation") {
    return rows.filter((row) => row.agentId !== "builtin:pronunciation");
  }
  if (name === "agent_job") {
    return rows.filter(
      (row) =>
        row.inputJson !== JSON.stringify({ agentId: "builtin:pronunciation" }),
    );
  }
  if (name === "mastery_item" || name === "mastery_event") {
    return rows.filter(
      (row) => typeof row.key !== "string" || !row.key.startsWith("shadowing:"),
    );
  }
  if (name === "learning_agent") {
    return rows.filter(
      (row) =>
        row.id !== "builtin:drill:shadowing" &&
        (typeof row.sourceMd !== "string" ||
          !row.sourceMd.includes("say-visible")),
    );
  }
  if (name === "conversation") {
    return rows.map((row) => {
      const modifiers = row.agentModifiersJson;
      if (
        typeof modifiers === "string" &&
        (modifiers.includes('"shadowing"') ||
          modifiers.includes('"say-visible"'))
      ) {
        return { ...row, agentModifiersJson: null };
      }
      return row;
    });
  }
  return rows;
}

export interface BackupSummary {
  conversations: number;
  turns: number;
  masteryItems: number;
  exportedAt: number;
  sourcePlatform: "macos" | "windows" | "linux" | "ios" | "unknown";
  restoreScope: "full" | "portable";
}

export async function buildBackupBundle(): Promise<{
  json: string;
  summary: BackupSummary;
}> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const [name, table] of Object.entries(TABLES)) {
    tables[name] = withoutRetiredPronunciationData(
      name,
      (await db.select().from(table)) as Record<string, unknown>[],
    );
  }
  const settings: Record<string, string> = {};
  for (const key of SETTINGS_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) settings[key] = value;
  }
  const personaMemories: Record<string, string> = {};
  for (const id of await listPersonaMemoryIds()) {
    personaMemories[id] = await readPersonaMemory(id);
  }
  const bundle: BackupBundle = {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    tables,
    profileMd: await readProfileRaw(),
    personaMemories,
    settings,
  };
  const portable: PortableBackupEnvelope = {
    kind: PORTABLE_BACKUP_KIND,
    version: PORTABLE_BACKUP_VERSION,
    exportedAt: new Date(bundle.exportedAt).toISOString(),
    source: { platform: desktopPlatform(), appVersion: "0.1.1" },
    data: portableDataFromLegacy(bundle),
    extensions: { desktopBackupV2: bundle },
  };
  return {
    json: JSON.stringify(portable, null, 2),
    summary: {
      conversations: tables.conversation.length,
      turns: tables.turn.length,
      masteryItems: tables.mastery_item.length,
      exportedAt: bundle.exportedAt,
      sourcePlatform: desktopPlatform(),
      restoreScope: "full",
    },
  };
}

// Export to the Downloads folder via the Rust command (atomic write + reveal in
// the file manager). Returns the absolute path of the written file.
export async function exportBackupToDownloads(): Promise<{
  path: string;
  summary: BackupSummary;
}> {
  const { json, summary } = await buildBackupBundle();
  const stamp = new Date()
    .toISOString()
    .slice(0, 16)
    .replace("T", "-")
    .replace(":", "");
  const path = await invoke<string>("export_backup", {
    content: json,
    fileName: `converloop-backup-${stamp}.json`,
  });
  return { path, summary };
}

export function parseBackupBundle(raw: string): {
  bundle: BackupBundle;
  summary: BackupSummary;
} {
  const parsed = JSON.parse(raw) as Partial<BackupBundle> &
    Partial<PortableBackupEnvelope>;
  if (parsed.kind === PORTABLE_BACKUP_KIND) {
    if (typeof parsed.version !== "number") {
      throw new Error("Not a Converloop backup file");
    }
    if (parsed.version > PORTABLE_BACKUP_VERSION) {
      throw new Error(
        `Backup version ${parsed.version} is newer than this app understands (${PORTABLE_BACKUP_VERSION})`,
      );
    }
    if (!parsed.data || typeof parsed.data !== "object") {
      throw new Error("Backup file has no portable data");
    }
    const portable = parsed as PortableBackupEnvelope;
    const native = portable.extensions?.desktopBackupV2;
    const bundle =
      native?.kind === BACKUP_KIND && native.version <= BACKUP_VERSION
        ? { ...native, restoreScope: "full" as const }
        : legacyBundleFromPortable(portable);
    return {
      bundle,
      summary: {
        conversations: bundle.tables.conversation?.length ?? 0,
        turns: bundle.tables.turn?.length ?? 0,
        masteryItems: bundle.tables.mastery_item?.length ?? 0,
        exportedAt: bundle.exportedAt ?? 0,
        sourcePlatform: portable.source?.platform ?? "unknown",
        restoreScope: bundle.restoreScope ?? "portable",
      },
    };
  }
  if (
    (parsed.kind !== BACKUP_KIND && parsed.kind !== LEGACY_BACKUP_KIND) ||
    typeof parsed.version !== "number"
  ) {
    throw new Error("Not a Converloop backup file");
  }
  if (parsed.version > BACKUP_VERSION) {
    throw new Error(
      `Backup version ${parsed.version} is newer than this app understands (${BACKUP_VERSION})`,
    );
  }
  if (!parsed.tables || typeof parsed.tables !== "object") {
    throw new Error("Backup file has no table data");
  }
  const bundle = parsed as BackupBundle;
  return {
    bundle,
    summary: {
      conversations: bundle.tables.conversation?.length ?? 0,
      turns: bundle.tables.turn?.length ?? 0,
      masteryItems: bundle.tables.mastery_item?.length ?? 0,
      exportedAt: bundle.exportedAt ?? 0,
      sourcePlatform: "unknown",
      restoreScope: "full",
    },
  };
}

// Full-replace restore: wipe each table and insert the bundle's rows (chunked —
// SQLite caps bound parameters), overwrite the profile MD and the mirrored
// settings keys. Caller confirms first and reloads the app afterwards so every
// module re-reads the restored state.
export async function importBackupBundle(bundle: BackupBundle): Promise<void> {
  const portableTables = new Set<TableName>([
    "mastery_item",
    "mastery_event",
    "conversation",
    "turn",
    "persona_agent",
    "conversation_participant",
    "chat_message",
    "learning_project",
  ]);
  for (const [name, table] of Object.entries(TABLES)) {
    if (
      bundle.restoreScope === "portable" &&
      !portableTables.has(name as TableName)
    ) {
      continue;
    }
    const rows = bundle.tables[name as TableName];
    await db.delete(table);
    const sanitizedRows = withoutRetiredPronunciationData(
      name,
      Array.isArray(rows) ? rows : [],
    );
    for (let i = 0; i < sanitizedRows.length; i += 50) {
      const chunk = sanitizedRows
        .slice(i, i + 50)
        .filter((r) => r && typeof r === "object");
      if (chunk.length > 0) {
        // Rows round-trip our own Drizzle shapes; the per-table generic isn't expressible across the union.
        await db.insert(table).values(chunk as never[]);
      }
    }
  }
  await ensureBuiltInPersonaAgents();
  if (bundle.version < 2) await backfillLegacyPersonaChat();

  // Relationship-memory Markdown is a desktop-native extension. A portable
  // import from iOS must not silently erase it while replacing shared data.
  if (bundle.restoreScope !== "portable") {
    for (const id of await listPersonaMemoryIds()) {
      await deletePersonaMemory(id);
    }
    if (bundle.personaMemories && typeof bundle.personaMemories === "object") {
      for (const [id, content] of Object.entries(bundle.personaMemories)) {
        if (typeof content === "string")
          await restorePersonaMemory(id, content);
      }
    }
  }
  if (typeof bundle.profileMd === "string") {
    await writeProfile(bundle.profileMd);
  }
  if (bundle.settings && typeof bundle.settings === "object") {
    for (const key of SETTINGS_KEYS) {
      const value = bundle.settings[key];
      if (typeof value === "string") localStorage.setItem(key, value);
    }
  }
}
