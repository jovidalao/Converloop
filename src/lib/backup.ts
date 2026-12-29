import { z } from "zod";
import { version as appVersion } from "../../package.json";
import { loadConfig } from "../config";
import { db } from "../db/client";
import {
  foldMasteryAccounting,
  type MasteryEventLike,
} from "../db/mastery-logic";
import { normalizeMasteryLanguageScope } from "../db/mastery-scope";
import {
  agentJob,
  appState,
  canDoGoal,
  conversation,
  learningAgent,
  learningProject,
  masteryEvent,
  masteryItem,
  memoryProposal,
  turn,
  turnAnnotation,
} from "../db/schema";
import { lookupKey, lookupSchema, lookups, studyKey } from "../db/study";
import { invoke, isDesktopRuntime } from "../native";
import { readProfileRaw, writeProfile } from "../profile/profile";
import { learningOnlyProfile } from "../profile/sanity";
import {
  LEGACY_RESTORE_KEYS,
  NATIVE_DESKTOP_BACKUP_KEYS,
} from "./data-registry";

// One-file learning-data backup: durable learner-owned data + the Markdown
// profile, as a single human-readable JSON bundle. Secrets, device settings,
// transient jobs, caches, and diagnostics deliberately stay on the device.

const BACKUP_VERSION = 2;
const LEGACY_BACKUP_KIND = "lang-agent.backup";
const BACKUP_KIND = "converloop.backup";
const PORTABLE_BACKUP_KIND = "converloop.portable-backup";
const PORTABLE_BACKUP_VERSION = 1;

const PORTABLE_CORE_COLLECTIONS = [
  "conversations",
  "turns",
  "masteryItems",
  "masteryEvents",
] as const;

const PORTABLE_OPTIONAL_COLLECTIONS = [
  "personas",
  "participants",
  "messages",
  "projects",
] as const;

const SAFE_APP_STATE_KEYS = new Set([
  lookupKey,
  studyKey,
  "learning.saved-scenes.v1",
  // Learner progress, not a cache or a device preference.
  "dictation-review:practice-log:v1",
  "dictation-review:progress:v3",
]);

// Tables in the bundle, keyed by their SQL names. Insert order doesn't matter
// (no FK constraints); rows round-trip through Drizzle's camelCase shape.
const TABLES = {
  mastery_item: masteryItem,
  mastery_event: masteryEvent,
  conversation: conversation,
  turn: turn,
  learning_agent: learningAgent,
  turn_annotation: turnAnnotation,
  memory_proposal: memoryProposal,
  agent_job: agentJob,
  learning_project: learningProject,
  app_state: appState,
  can_do_goal: canDoGoal,
} as const;

type TableName = keyof typeof TABLES;

const RESTORE_SNAPSHOT_KEYS = Array.from(
  new Set([...LEGACY_RESTORE_KEYS, ...NATIVE_DESKTOP_BACKUP_KEYS]),
);

function readLocalSettings(keys: readonly string[]): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const key of keys) {
    const value = localStorage.getItem(key);
    if (value !== null) settings[key] = value;
  }
  return settings;
}

function replaceLocalSettings(
  source: Readonly<Record<string, string>>,
  keys: readonly string[],
): void {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string") localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  }
}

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
  /** Portable envelopes never move device configuration between machines. */
  preserveDeviceSettings?: boolean;
  /** Learning identity is portable even though it currently lives inside config. */
  portableLearningConfig?: {
    nativeLanguage: string;
    targetLanguage: string;
    level: string;
  } | null;
}

interface PortableBackupEnvelope {
  kind: typeof PORTABLE_BACKUP_KIND;
  version: number;
  exportedAt: string;
  source: {
    platform: "macos" | "windows" | "linux" | "ios" | "android";
    appVersion?: string | null;
  };
  data: {
    profile: Record<string, unknown> | null;
    conversations: Record<string, unknown>[];
    turns: Record<string, unknown>[];
    masteryItems: Record<string, unknown>[];
    masteryEvents: Record<string, unknown>[];
    personas?: Record<string, unknown>[];
    participants?: Record<string, unknown>[];
    messages?: Record<string, unknown>[];
    projects?: Record<string, unknown>[];
  };
  extensions: {
    desktopBackupV2?: BackupBundle;
    [key: string]: unknown;
  };
}

function hasNoControlCharacters(value: string): boolean {
  return [...value].every((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint >= 32 && codePoint !== 127;
  });
}

const PortableIdSchema = z
  .string()
  .min(1, "must not be empty")
  .max(128, "must be at most 128 characters")
  .refine((value) => value === value.trim(), "must not have outer whitespace")
  .refine(hasNoControlCharacters, "must not contain control characters");

const PortableDateSchema = z
  .string()
  .datetime({ offset: true, message: "must be an ISO-8601 date-time" });

const NullableStringSchema = z.string().nullable().optional();
const NonNegativeIntegerSchema = z.number().int().nonnegative();
const JsonStringSchema = z
  .string()
  .refine((value) => {
    try {
      JSON.parse(value);
      return true;
    } catch {
      return false;
    }
  }, "must contain valid JSON")
  .nullable()
  .optional();

const MasteryKeySchema = z
  .string()
  .min(3, "must include a namespace and value")
  .max(192, "must be at most 192 characters")
  .refine((value) => value === value.trim(), "must not have outer whitespace")
  .refine((value) => value === value.toLowerCase(), "must be lowercase")
  .refine(
    (value) =>
      /^[a-z][a-z0-9_]*:[^:\s]+$/u.test(value) && hasNoControlCharacters(value),
    'must use the stable "namespace:value" form',
  )
  .refine(
    (value) => !value.startsWith("quick:"),
    "must not use the temporary quick: namespace",
  );

const MasteryLanguageScopeSchema = z
  .string()
  .min(2, "must identify a target language")
  .max(35, "must be at most 35 characters")
  .regex(
    /^(?:[a-z]{2,3}(?:-[a-z0-9]{2,8})*|x(?:-[a-z0-9]{1,8})+)$/,
    "must be a normalized BCP-47 language scope",
  )
  .refine((value) => value === value.trim(), "must not have outer whitespace")
  .refine((value) => value === value.toLowerCase(), "must be normalized");

const PortableProfileSchema = z
  .object({
    id: PortableIdSchema,
    nativeLanguage: z.string().trim().min(1),
    targetLanguage: z.string().trim().min(1),
    level: z.string().trim().min(1),
    profileMarkdown: z.string(),
    createdAt: PortableDateSchema,
    updatedAt: PortableDateSchema,
  })
  .passthrough();

const PortableConversationSchema = z
  .object({
    id: PortableIdSchema,
    // Optional for early v1 fixtures. Missing scope inherits the profile's
    // target language; explicit scope lets one desktop backup carry multiple
    // language-specific conversations without changing conversation IDs.
    targetLanguage: MasteryLanguageScopeSchema.optional(),
    createdAt: PortableDateSchema,
    updatedAt: PortableDateSchema,
    kind: z.enum(["practice", "learning_agent"]),
    learningAgentID: NullableStringSchema,
    summary: NullableStringSchema,
    summaryThroughTurnID: NullableStringSchema,
    parentConversationID: NullableStringSchema,
    branchSourceTurnID: NullableStringSchema,
    branchKind: NullableStringSchema,
    agentModifiersJSON: JsonStringSchema,
    recommendationID: NullableStringSchema,
    pinned: z.boolean(),
    title: z.string().nullable().optional(),
    titleTurnCount: NonNegativeIntegerSchema.nullable().optional(),
    chatMode: z.string().nullable().optional(),
  })
  .passthrough();

const PortableTurnSchema = z
  .object({
    id: PortableIdSchema,
    createdAt: PortableDateSchema,
    conversationID: PortableIdSchema,
    userInput: z.string(),
    displayText: NullableStringSchema,
    origin: z
      .enum([
        "user_authored",
        "prompt_command",
        "topic_generated",
        "reply_suggestion",
        "training_kickoff",
        "lesson_kickoff",
        "system_action",
      ])
      .nullable()
      .optional(),
    recommendationID: NullableStringSchema,
    reply: z.string(),
    analysisJSON: JsonStringSchema,
    explainCount: NonNegativeIntegerSchema,
    explainText: NullableStringSchema,
    bilingualCount: NonNegativeIntegerSchema,
    bilingualJSON: JsonStringSchema,
    excludeFromContext: z.boolean(),
  })
  .passthrough();

const PortableMasteryTypeSchema = z.enum([
  "vocab",
  "grammar",
  "collocation",
  "error_pattern",
  "expression_gap",
  // iOS already records these; desktop maps them into its closest storage type.
  "listening",
  "phrase",
]);

const PortableMasteryStatusSchema = z.enum([
  "new",
  "struggling",
  "familiar",
  "learning",
  "known",
]);

const PortableMasteryItemSchema = z
  .object({
    id: PortableIdSchema,
    type: PortableMasteryTypeSchema,
    key: MasteryKeySchema,
    // Optional only for v1 fixtures written before language namespacing. Such
    // rows inherit data.profile.targetLanguage during validation/import.
    targetLanguage: MasteryLanguageScopeSchema.optional(),
    label: z.string().trim().min(1).max(240),
    status: PortableMasteryStatusSchema,
    statusOverride: PortableMasteryStatusSchema.nullable().optional(),
    statusOverrideAt: PortableDateSchema.nullable().optional(),
    statusOverrideReason: NullableStringSchema,
    seenCount: NonNegativeIntegerSchema,
    errorCount: NonNegativeIntegerSchema,
    lastSeenAt: PortableDateSchema,
    example: NullableStringSchema,
    notes: NullableStringSchema,
  })
  .passthrough()
  .refine((row) => row.errorCount <= row.seenCount, {
    path: ["errorCount"],
    message: "must not exceed seenCount",
  });

const PortableMasteryEventSchema = z
  .object({
    id: PortableIdSchema,
    createdAt: PortableDateSchema,
    turnID: NullableStringSchema,
    key: MasteryKeySchema,
    targetLanguage: MasteryLanguageScopeSchema.optional(),
    label: z.string().trim().min(1).max(240),
    type: PortableMasteryTypeSchema,
    kind: z.enum(["error", "correct", "introduced", "gap"]),
    source: z.enum(["tutor", "review", "manual"]),
    evidence: NullableStringSchema,
    note: NullableStringSchema,
    payloadJSON: JsonStringSchema,
  })
  .passthrough();

const PortableLegacyEntitySchema = z
  .object({ id: PortableIdSchema })
  .passthrough();

const PortableProjectSchema = z
  .object({
    id: PortableIdSchema,
    title: z.string(),
    goal: z.string(),
    status: z.enum(["active", "completed", "archived"]),
    notes: NullableStringSchema,
    sourcePrompt: NullableStringSchema,
    planMarkdown: z.string(),
    taskPlanJSON: JsonStringSchema,
    lessonAgentIDsJSON: z.string().refine((value) => {
      try {
        return Array.isArray(JSON.parse(value));
      } catch {
        return false;
      }
    }, "must contain a JSON array"),
    completedLessonIDsJSON: z.string().refine((value) => {
      try {
        return Array.isArray(JSON.parse(value));
      } catch {
        return false;
      }
    }, "must contain a JSON array"),
    createdAt: PortableDateSchema,
    updatedAt: PortableDateSchema,
  })
  .passthrough();

const PortableEnvelopeSchema = z
  .object({
    kind: z.literal(PORTABLE_BACKUP_KIND),
    version: z.number().int().min(1).max(PORTABLE_BACKUP_VERSION),
    exportedAt: PortableDateSchema,
    source: z
      .object({
        platform: z.enum(["macos", "windows", "linux", "ios", "android"]),
        appVersion: z.string().nullable().optional(),
      })
      .passthrough(),
    data: z
      .object({
        profile: PortableProfileSchema.nullable().optional().default(null),
        conversations: z.array(PortableConversationSchema),
        turns: z.array(PortableTurnSchema),
        masteryItems: z.array(PortableMasteryItemSchema),
        masteryEvents: z.array(PortableMasteryEventSchema),
        personas: z.array(PortableLegacyEntitySchema).optional().default([]),
        participants: z
          .array(PortableLegacyEntitySchema)
          .optional()
          .default([]),
        messages: z.array(PortableLegacyEntitySchema).optional().default([]),
        projects: z.array(PortableProjectSchema).optional().default([]),
      })
      .passthrough(),
    extensions: z.record(z.string(), z.unknown()),
  })
  .passthrough()
  .superRefine((envelope, ctx) => {
    function unique(rows: Array<{ id: string }>, collection: string): void {
      const seen = new Set<string>();
      rows.forEach((row, index) => {
        if (seen.has(row.id)) {
          ctx.addIssue({
            code: "custom",
            path: ["data", collection, index, "id"],
            message: `duplicates id "${row.id}"`,
          });
        }
        seen.add(row.id);
      });
    }

    unique(envelope.data.conversations, "conversations");
    unique(envelope.data.turns, "turns");
    unique(envelope.data.masteryItems, "masteryItems");
    unique(envelope.data.masteryEvents, "masteryEvents");
    unique(envelope.data.projects, "projects");

    const conversationIds = new Set(
      envelope.data.conversations.map((row) => row.id),
    );
    const turnsById = new Map(
      envelope.data.turns.map((row) => [row.id, row] as const),
    );
    envelope.data.turns.forEach((row, index) => {
      if (!conversationIds.has(row.conversationID)) {
        ctx.addIssue({
          code: "custom",
          path: ["data", "turns", index, "conversationID"],
          message: `references missing conversation "${row.conversationID}"`,
        });
      }
    });
    envelope.data.conversations.forEach((row, index) => {
      if (!row.summaryThroughTurnID) return;
      const watermark = turnsById.get(row.summaryThroughTurnID);
      if (!watermark || watermark.conversationID !== row.id) {
        ctx.addIssue({
          code: "custom",
          path: ["data", "conversations", index, "summaryThroughTurnID"],
          message: `must reference a turn in conversation "${row.id}"`,
        });
      }
    });

    const profileScope = normalizeMasteryLanguageScope(
      envelope.data.profile?.targetLanguage ?? "",
    );
    envelope.data.conversations.forEach((row, index) => {
      if (!(row.targetLanguage ?? profileScope)) {
        ctx.addIssue({
          code: "custom",
          path: ["data", "conversations", index, "targetLanguage"],
          message:
            "is required when data.profile.targetLanguage cannot supply the scope",
        });
      }
    });
    const masteryKeys = new Set<string>();
    envelope.data.masteryItems.forEach((row, index) => {
      const scope = row.targetLanguage ?? profileScope;
      if (!scope) {
        ctx.addIssue({
          code: "custom",
          path: ["data", "masteryItems", index, "targetLanguage"],
          message:
            "is required when data.profile.targetLanguage cannot supply the scope",
        });
        return;
      }
      if (scope !== profileScope) {
        ctx.addIssue({
          code: "custom",
          path: ["data", "masteryItems", index, "targetLanguage"],
          message: `must match data.profile.targetLanguage scope "${profileScope}"`,
        });
      }
      if (masteryKeys.has(row.key)) {
        ctx.addIssue({
          code: "custom",
          path: ["data", "masteryItems", index, "key"],
          message: `duplicates globally unique portable mastery key "${row.key}"`,
        });
      }
      masteryKeys.add(row.key);
    });
    envelope.data.masteryEvents.forEach((row, index) => {
      const scope = row.targetLanguage ?? profileScope;
      if (!scope) {
        ctx.addIssue({
          code: "custom",
          path: ["data", "masteryEvents", index, "targetLanguage"],
          message:
            "is required when data.profile.targetLanguage cannot supply the scope",
        });
        return;
      }
      if (scope !== profileScope) {
        ctx.addIssue({
          code: "custom",
          path: ["data", "masteryEvents", index, "targetLanguage"],
          message: `must match data.profile.targetLanguage scope "${profileScope}"`,
        });
      }
      if (!masteryKeys.has(row.key)) {
        ctx.addIssue({
          code: "custom",
          path: ["data", "masteryEvents", index, "key"],
          message: `references missing mastery item "${row.key}"`,
        });
      }
    });
  });

type ValidPortableEnvelope = z.infer<typeof PortableEnvelopeSchema>;

function readableValidationError(error: z.ZodError): Error {
  const issue = error.issues[0];
  const path = issue?.path.length ? issue.path.join(".") : "root";
  const suffix =
    error.issues.length > 1 ? ` (+${error.issues.length - 1} more)` : "";
  return new Error(
    `Invalid Converloop portable backup at ${path}: ${issue?.message ?? "invalid data"}${suffix}`,
  );
}

function validatePortableEnvelope(value: unknown): ValidPortableEnvelope {
  const result = PortableEnvelopeSchema.safeParse(value);
  if (!result.success) throw readableValidationError(result.error);
  return result.data;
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

function portableStatusFromDesktop(
  value: unknown,
  seenCount: number,
  errorCount: number,
): "new" | "struggling" | "familiar" | "known" {
  if (value === "struggling" || value === "known") return value;
  return seenCount === 0 && errorCount === 0 ? "new" : "familiar";
}

function desktopStatusFromPortable(
  value: z.infer<typeof PortableMasteryStatusSchema>,
): "struggling" | "learning" | "known" {
  if (value === "struggling" || value === "known") return value;
  return "learning";
}

function desktopTypeFromPortable(
  value: z.infer<typeof PortableMasteryTypeSchema>,
): "vocab" | "grammar" | "collocation" | "error_pattern" | "expression_gap" {
  if (value === "listening") return "vocab";
  if (value === "phrase") return "collocation";
  return value;
}

function desktopTurnOriginFromPortable(
  value: z.infer<typeof PortableTurnSchema>["origin"],
): "user_authored" | "prompt_command" | "training_kickoff" | "system_action" {
  if (value === "prompt_command" || value === "reply_suggestion") {
    return "prompt_command";
  }
  if (value === "training_kickoff" || value === "lesson_kickoff") {
    return "training_kickoff";
  }
  if (value === "topic_generated" || value === "system_action") {
    return "system_action";
  }
  return "user_authored";
}

function portableDataFromLegacy(
  bundle: BackupBundle,
  allScopes = false,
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
          profileMarkdown: learningOnlyProfile(bundle.profileMd ?? ""),
          createdAt: isoDate(bundle.exportedAt),
          updatedAt: isoDate(bundle.exportedAt),
        }
      : null;
  const profileScope = normalizeMasteryLanguageScope(
    stringValue(config.targetLanguage, "English"),
  );
  const conversations = (bundle.tables.conversation ?? []).map((row) => ({
    id: stringValue(row.id),
    targetLanguage: normalizeMasteryLanguageScope(
      stringValue(row.targetLanguage, profileScope),
    ),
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
      origin: typeof row.origin === "string" ? row.origin : "user_authored",
      recommendationID: null,
      reply: stringValue(row.reply),
      analysisJSON: optionalString(row.analysisJson),
      explainCount: numberValue(row.explainCount),
      explainText: null,
      bilingualCount: numberValue(row.bilingualCount),
      bilingualJSON: null,
      excludeFromContext: numberValue(row.excludeFromContext) === 1,
    }));
  // Portable v1 has one learner profile target language and existing iOS
  // readers treat mastery keys as globally unique. Project only that scope
  // into canonical data; desktopBackupV2 retains every language losslessly.
  const masteryItems = (bundle.tables.mastery_item ?? [])
    .filter(
      (row) =>
        allScopes ||
        normalizeMasteryLanguageScope(
          stringValue(row.targetLanguage, profileScope),
        ) === profileScope,
    )
    .map((row) => {
      const seenCount = numberValue(row.seenCount);
      const errorCount = numberValue(row.errorCount);
      return {
        id: stringValue(row.id),
        type: stringValue(row.type),
        key: stringValue(row.key),
        targetLanguage: normalizeMasteryLanguageScope(
          stringValue(row.targetLanguage, profileScope),
        ),
        label: stringValue(row.label),
        status: portableStatusFromDesktop(row.status, seenCount, errorCount),
        statusOverride:
          row.statusOverride == null
            ? null
            : portableStatusFromDesktop(
                row.statusOverride,
                seenCount,
                errorCount,
              ),
        statusOverrideAt:
          row.statusOverrideAt == null ? null : isoDate(row.statusOverrideAt),
        statusOverrideReason: optionalString(row.statusOverrideReason),
        seenCount,
        errorCount,
        lastSeenAt: isoDate(row.lastSeenAt, bundle.exportedAt),
        example: optionalString(row.example),
        notes: optionalString(row.notes),
      };
    });
  const masteryKeys = new Set(
    masteryItems.map((row) => `${row.targetLanguage}\u0000${row.key}`),
  );
  const masteryEvents = (bundle.tables.mastery_event ?? [])
    // An item can be intentionally deleted while its native audit events stay
    // behind. Portable data is a self-contained projection, so omit those
    // orphaned events instead of exporting a broken reference.
    .filter((row) => {
      const scope = normalizeMasteryLanguageScope(
        stringValue(row.targetLanguage, profileScope),
      );
      return masteryKeys.has(`${scope}\u0000${stringValue(row.key)}`);
    })
    .map((row) => ({
      id: stringValue(row.id),
      createdAt: isoDate(row.createdAt, bundle.exportedAt),
      turnID: optionalString(row.turnId),
      key: stringValue(row.key),
      targetLanguage: normalizeMasteryLanguageScope(
        stringValue(row.targetLanguage, profileScope),
      ),
      label: stringValue(row.label),
      type: stringValue(row.type),
      kind: stringValue(row.kind),
      source: stringValue(row.source),
      evidence: optionalString(row.evidence),
      note: optionalString(row.note),
      payloadJSON: optionalString(row.payloadJson),
    }));
  // Canonical export is deliberately the shared five-collection learning
  // core. Desktop projects and capabilities remain lossless in
  // extensions.desktopBackupV2 instead of forcing mobile readers to adopt a
  // desktop-only product concept. Legacy optional arrays are still accepted
  // on import below.
  return {
    profile,
    conversations,
    turns,
    masteryItems,
    masteryEvents,
  };
}

function legacyBundleFromPortable(
  portable: ValidPortableEnvelope,
  optionalCollectionsPresent: ReadonlySet<
    (typeof PORTABLE_OPTIONAL_COLLECTIONS)[number]
  >,
): BackupBundle {
  const now = timestamp(portable.exportedAt);
  const profile = objectValue(portable.data.profile);
  const profileScope = normalizeMasteryLanguageScope(
    stringValue(profile.targetLanguage),
  );
  const tables: Record<string, Record<string, unknown>[]> = {
    mastery_item: portable.data.masteryItems.map((row) => ({
      id: row.id,
      type: desktopTypeFromPortable(row.type),
      key: row.key,
      targetLanguage: row.targetLanguage ?? profileScope,
      label: row.label,
      status: desktopStatusFromPortable(row.status),
      statusOverride:
        row.statusOverride == null
          ? null
          : desktopStatusFromPortable(row.statusOverride),
      statusOverrideAt:
        row.statusOverrideAt == null
          ? null
          : timestamp(row.statusOverrideAt, now),
      statusOverrideReason: row.statusOverrideReason ?? null,
      seenCount: row.seenCount,
      errorCount: row.errorCount,
      lastSeenAt: timestamp(row.lastSeenAt, now),
      lastRetrievedAt: null,
      example: row.example ?? null,
      notes: row.notes ?? null,
    })),
    mastery_event: portable.data.masteryEvents.map((row) => ({
      id: row.id,
      createdAt: timestamp(row.createdAt, now),
      turnId: row.turnID ?? null,
      key: row.key,
      targetLanguage: row.targetLanguage ?? profileScope,
      label: row.label,
      type: desktopTypeFromPortable(row.type),
      kind: row.kind,
      source: row.source,
      evidence: row.evidence ?? null,
      note: row.note ?? null,
      payloadJson: row.payloadJSON ?? null,
    })),
    conversation: portable.data.conversations.map((row) => ({
      id: row.id,
      targetLanguage: row.targetLanguage ?? profileScope,
      title: row.title?.trim() || "Conversation",
      createdAt: timestamp(row.createdAt, now),
      updatedAt: timestamp(row.updatedAt, now),
      kind: row.kind,
      learningAgentId: row.learningAgentID ?? null,
      summary: row.summary ?? null,
      summaryThroughId: row.summaryThroughTurnID ?? null,
      parentConversationId: row.parentConversationID ?? null,
      branchSourceTurnId: row.branchSourceTurnID ?? null,
      branchKind: row.branchKind ?? null,
      agentModifiersJson: row.agentModifiersJSON ?? null,
      pinned: row.pinned ? 1 : 0,
    })),
    turn: portable.data.turns.map((row) => ({
      id: row.id,
      createdAt: timestamp(row.createdAt, now),
      userInput: row.userInput,
      reply: row.reply,
      analysisJson: row.analysisJSON ?? null,
      conversationId: row.conversationID,
      explainCount: row.explainCount,
      bilingualCount: row.bilingualCount,
      excludeFromContext: row.excludeFromContext ? 1 : 0,
      displayText: row.displayText ?? null,
      origin: desktopTurnOriginFromPortable(row.origin),
      internalInstruction: null,
      copiedFromTurnId: null,
    })),
    persona_agent: [],
    conversation_participant: [],
    chat_message: [],
    learning_agent: [],
    turn_annotation: [],
    memory_proposal: [],
    agent_job: [],
    app_state: [],
  };
  if (
    portable.source.platform !== "ios" &&
    optionalCollectionsPresent.has("projects")
  ) {
    tables.learning_project = portable.data.projects.map((row) => ({
      id: row.id,
      title: row.title,
      goal: row.goal,
      status: row.status,
      planMd: row.planMarkdown,
      notesMd: row.notes ?? "",
      sourcePrompt: row.sourcePrompt ?? null,
      taskPlanJson: row.taskPlanJSON ?? null,
      lessonAgentIdsJson: row.lessonAgentIDsJSON,
      completedLessonIdsJson: row.completedLessonIDsJSON,
      createdAt: timestamp(row.createdAt, now),
      updatedAt: timestamp(row.updatedAt, now),
    }));
  }
  return {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: now,
    tables,
    profileMd:
      typeof profile.profileMarkdown === "string"
        ? learningOnlyProfile(profile.profileMarkdown)
        : null,
    settings: {},
    restoreScope: "portable",
    preserveDeviceSettings: true,
    portableLearningConfig:
      typeof profile.nativeLanguage === "string" &&
      typeof profile.targetLanguage === "string" &&
      typeof profile.level === "string"
        ? {
            nativeLanguage: profile.nativeLanguage,
            targetLanguage: profile.targetLanguage,
            level: profile.level,
          }
        : null,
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

function safeNativeRows(
  name: string,
  rows: Record<string, unknown>[],
): Record<string, unknown>[] {
  const activeRows = withoutRetiredPronunciationData(name, rows);
  if (name === "agent_job") {
    // Jobs are transient diagnostics. In particular, their input/output
    // bodies can contain whole prompts and model responses.
    return [];
  }
  if (name === "app_state") {
    // app_state mixes durable progress with derived caches and a settings
    // mirror. Export only the small, explicit learner-progress allowlist.
    return activeRows.filter(
      (row) => typeof row.key === "string" && SAFE_APP_STATE_KEYS.has(row.key),
    );
  }
  if (name === "turn") {
    // One-turn-only app directives are not learner data and are never needed
    // after the reply has been persisted.
    return activeRows.map((row) => ({ ...row, internalInstruction: null }));
  }
  return activeRows;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function owns(record: Record<string, unknown>, key: string): boolean {
  return Object.getOwnPropertyDescriptor(record, key) !== undefined;
}

function nativeBundleFromUnknown(
  value: unknown,
  options: { extension: boolean },
): BackupBundle | null {
  if (!isPlainRecord(value)) return null;
  if (value.kind !== BACKUP_KIND && value.kind !== LEGACY_BACKUP_KIND) {
    return null;
  }
  if (
    typeof value.version !== "number" ||
    !Number.isInteger(value.version) ||
    value.version < 1 ||
    value.version > BACKUP_VERSION
  ) {
    return null;
  }
  if (!isPlainRecord(value.tables)) return null;
  if (
    options.extension &&
    (!isPlainRecord(value.settings) ||
      !(Object.keys(TABLES) as TableName[]).every((name) =>
        owns(value.tables as Record<string, unknown>, name),
      ))
  ) {
    // A partial extension is not a restore manifest: interpreting omitted
    // tables as [] would silently erase local desktop assets. Ignore it and
    // restore only the independently validated portable canonical core.
    return null;
  }

  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const [name, rows] of Object.entries(value.tables)) {
    if (!Array.isArray(rows)) return null;
    if (!rows.every(isPlainRecord)) return null;
    tables[name] = rows;
  }
  const settings: Record<string, string> = {};
  if (isPlainRecord(value.settings)) {
    for (const [key, setting] of Object.entries(value.settings)) {
      if (typeof setting === "string") settings[key] = setting;
    }
  }
  const exportedAt = numberValue(value.exportedAt, 0);
  if (exportedAt <= 0) return null;
  if (
    value.profileMd !== undefined &&
    value.profileMd !== null &&
    typeof value.profileMd !== "string"
  ) {
    return null;
  }

  const bundle: BackupBundle = {
    kind: value.kind,
    version: value.version,
    exportedAt,
    tables,
    profileMd:
      typeof value.profileMd === "string"
        ? learningOnlyProfile(value.profileMd)
        : null,
    settings,
  };
  if (options.extension) {
    bundle.restoreScope = "full";
    bundle.preserveDeviceSettings = true;
  }
  return bundle;
}

function sanitizeNativeBundleForRestore(bundle: BackupBundle): BackupBundle {
  const tables: Record<string, Record<string, unknown>[]> = {
    ...bundle.tables,
  };
  const settingsConfig = parseJsonObject(bundle.settings["lang-agent.config"]);
  const liveConfig = parseJsonObject(
    typeof localStorage === "undefined"
      ? undefined
      : localStorage.getItem("lang-agent.config"),
  );
  const legacyScope = normalizeMasteryLanguageScope(
    bundle.portableLearningConfig?.targetLanguage ??
      stringValue(
        settingsConfig.targetLanguage,
        stringValue(liveConfig.targetLanguage),
      ),
  );
  for (const name of ["mastery_item", "mastery_event"] as const) {
    const rows = tables[name];
    if (!Array.isArray(rows)) continue;
    tables[name] = rows.map((row) => ({
      ...row,
      targetLanguage: normalizeMasteryLanguageScope(
        stringValue(row.targetLanguage, legacyScope),
      ),
    }));
  }
  const conversations = tables.conversation;
  if (Array.isArray(conversations)) {
    tables.conversation = conversations.map((row) => ({
      ...row,
      // Native v1/v2 files predate conversation language ownership and may
      // carry either no value or a display language such as "English". Bring
      // both forms onto the same normalized scope before validation; an absent
      // fallback remains empty and is rejected by the restore preflight.
      targetLanguage: normalizeMasteryLanguageScope(
        stringValue(row.targetLanguage, legacyScope),
      ),
    }));
  }
  for (const name of Object.keys(TABLES) as TableName[]) {
    const rows = tables[name];
    if (Array.isArray(rows)) tables[name] = safeNativeRows(name, rows);
  }
  return {
    ...bundle,
    tables,
    profileMd:
      typeof bundle.profileMd === "string"
        ? learningOnlyProfile(bundle.profileMd)
        : null,
  };
}

function extensionRowsById(
  rows: Record<string, unknown>[],
): Map<string, Record<string, unknown>> {
  const byId = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    if (typeof row.id === "string" && !byId.has(row.id)) byId.set(row.id, row);
  }
  return byId;
}

/**
 * Portable canonical rows own every shared field. A complete desktop extension
 * may only restore fields that portable v1 cannot represent, and only onto the
 * exact stable identity already validated by the canonical envelope.
 */
function supplementCanonicalDesktopFields(
  canonical: BackupBundle,
  extension: BackupBundle,
): BackupBundle {
  const extensionItems = extensionRowsById(extension.tables.mastery_item ?? []);
  const extensionTurns = extensionRowsById(extension.tables.turn ?? []);
  const tables = { ...canonical.tables };

  tables.mastery_item = (canonical.tables.mastery_item ?? []).map((row) => {
    const extra = extensionItems.get(stringValue(row.id));
    const sameIdentity =
      extra &&
      stringValue(extra.key) === stringValue(row.key) &&
      stringValue(extra.targetLanguage) === stringValue(row.targetLanguage);
    return {
      ...row,
      // Desktop retention projection cache. Canonical events/shared counters
      // remain authoritative; only this otherwise-unrepresentable timestamp is
      // recovered from the matching native row.
      lastRetrievedAt: sameIdentity
        ? (extra.lastRetrievedAt ?? null)
        : (row.lastRetrievedAt ?? null),
    };
  });

  tables.turn = (canonical.tables.turn ?? []).map((row) => {
    const extra = extensionTurns.get(stringValue(row.id));
    const sameIdentity =
      extra &&
      stringValue(extra.conversationId) === stringValue(row.conversationId);
    return {
      ...row,
      // Branch-copy provenance prevents duplicated production evidence after a
      // desktop round trip. One-turn app instructions are deliberately never
      // restored across the backup boundary.
      copiedFromTurnId: sameIdentity
        ? (extra.copiedFromTurnId ?? null)
        : (row.copiedFromTurnId ?? null),
      internalInstruction: null,
    };
  });

  return { ...canonical, tables };
}

function mergePortableCanonicalWithDesktopExtension(
  canonical: BackupBundle,
  extension: BackupBundle,
  profileScope: string,
): BackupBundle {
  const supplementedCanonical = supplementCanonicalDesktopFields(
    canonical,
    extension,
  );
  const extensionItems = extension.tables.mastery_item ?? [];
  const extensionEvents = extension.tables.mastery_event ?? [];
  return {
    ...extension,
    // Canonical envelope metadata/profile is validated independently and is
    // authoritative. The extension cannot replace it with a hostile/stale copy.
    exportedAt: canonical.exportedAt,
    profileMd: canonical.profileMd,
    tables: {
      ...extension.tables,
      conversation: supplementedCanonical.tables.conversation ?? [],
      turn: supplementedCanonical.tables.turn ?? [],
      mastery_item: [
        ...(supplementedCanonical.tables.mastery_item ?? []),
        ...extensionItems.filter(
          (row) => stringValue(row.targetLanguage) !== profileScope,
        ),
      ],
      mastery_event: [
        ...(canonical.tables.mastery_event ?? []),
        ...extensionEvents.filter(
          (row) => stringValue(row.targetLanguage) !== profileScope,
        ),
      ],
    },
    restoreScope: "full",
    preserveDeviceSettings: true,
    portableLearningConfig: canonical.portableLearningConfig,
  };
}

export interface BackupSummary {
  conversations: number;
  turns: number;
  masteryItems: number;
  exportedAt: number;
  sourcePlatform: "macos" | "windows" | "linux" | "ios" | "android" | "unknown";
  restoreScope: "full" | "portable";
}

export async function buildBackupBundle(): Promise<{
  json: string;
  summary: BackupSummary;
}> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const [name, table] of Object.entries(TABLES)) {
    tables[name] = safeNativeRows(
      name,
      (await db.select().from(table)) as Record<string, unknown>[],
    );
  }
  const exportedMasteryKeys = new Set(
    tables.mastery_item.map(
      (row) =>
        `${stringValue(row.targetLanguage)}\u0000${stringValue(row.key)}`,
    ),
  );
  tables.mastery_event = tables.mastery_event.filter((row) =>
    exportedMasteryKeys.has(
      `${stringValue(row.targetLanguage)}\u0000${stringValue(row.key)}`,
    ),
  );
  const configJson = localStorage.getItem("lang-agent.config");
  const learningIdentitySettings: Record<string, string> = configJson
    ? { "lang-agent.config": configJson }
    : {};
  const nativeAssetSettings = readLocalSettings(NATIVE_DESKTOP_BACKUP_KEYS);
  const rawProfile = await readProfileRaw();
  const bundle: BackupBundle = {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    tables,
    profileMd: rawProfile ? learningOnlyProfile(rawProfile) : null,
    // Only desktop user assets selected by the typed registry are lossless in
    // the native extension. Provider, voice, appearance, and other device
    // preferences remain local to the receiving machine.
    settings: nativeAssetSettings,
  };
  const portable: PortableBackupEnvelope = {
    kind: PORTABLE_BACKUP_KIND,
    version: PORTABLE_BACKUP_VERSION,
    exportedAt: new Date(bundle.exportedAt).toISOString(),
    source: { platform: desktopPlatform(), appVersion },
    data: portableDataFromLegacy({
      ...bundle,
      settings: learningIdentitySettings,
    }),
    extensions: { desktopBackupV2: bundle },
  };
  // Validate the exact envelope, but serialize the original object rather than
  // Zod's default-expanded value so optional retired collections stay absent
  // from new canonical exports.
  validatePortableEnvelope(portable);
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

// MyGo returns an empty path if the user cancels the native save dialog.
export async function exportBackupAs() {
  const { json } = await buildBackupBundle();
  return invoke<string>("save_backup_as", { content: json });
}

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
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Invalid Converloop backup: the file is not valid JSON");
  }
  if (!isPlainRecord(parsed)) {
    throw new Error("Not a Converloop backup file");
  }

  if (parsed.kind === PORTABLE_BACKUP_KIND) {
    if (
      typeof parsed.version === "number" &&
      parsed.version > PORTABLE_BACKUP_VERSION
    ) {
      throw new Error(
        `Backup version ${parsed.version} is newer than this app understands (${PORTABLE_BACKUP_VERSION})`,
      );
    }
    if (!isPlainRecord(parsed.data)) {
      throw new Error(
        "Invalid Converloop portable backup at data: must be an object",
      );
    }
    for (const collection of PORTABLE_CORE_COLLECTIONS) {
      if (!Array.isArray(parsed.data[collection])) {
        throw new Error(
          `Invalid Converloop portable backup at data.${collection}: must be an array`,
        );
      }
    }
    const optionalCollectionsPresent = new Set<
      (typeof PORTABLE_OPTIONAL_COLLECTIONS)[number]
    >();
    for (const collection of PORTABLE_OPTIONAL_COLLECTIONS) {
      if (owns(parsed.data, collection)) {
        optionalCollectionsPresent.add(collection);
      }
    }

    const portable = validatePortableEnvelope(parsed);
    const profile = portable.data.profile;
    const learningConfig = profile
      ? {
          nativeLanguage: profile.nativeLanguage,
          targetLanguage: profile.targetLanguage,
          level: profile.level,
        }
      : null;
    const canonical = legacyBundleFromPortable(
      portable,
      optionalCollectionsPresent,
    );
    const nativeCandidate = nativeBundleFromUnknown(
      portable.extensions.desktopBackupV2,
      { extension: true },
    );
    const bundle = nativeCandidate
      ? mergePortableCanonicalWithDesktopExtension(
          canonical,
          sanitizeNativeBundleForRestore({
            ...nativeCandidate,
            restoreScope: "full",
            preserveDeviceSettings: true,
            portableLearningConfig: learningConfig,
          }),
          normalizeMasteryLanguageScope(profile?.targetLanguage ?? ""),
        )
      : canonical;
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
  if (parsed.kind !== BACKUP_KIND && parsed.kind !== LEGACY_BACKUP_KIND) {
    throw new Error("Not a Converloop backup file");
  }
  if (typeof parsed.version === "number" && parsed.version > BACKUP_VERSION) {
    throw new Error(
      `Backup version ${parsed.version} is newer than this app understands (${BACKUP_VERSION})`,
    );
  }
  const native = nativeBundleFromUnknown(parsed, { extension: false });
  if (!native) {
    throw new Error(
      "Invalid Converloop native backup: version, timestamp, or table data is invalid",
    );
  }
  const bundle = sanitizeNativeBundleForRestore(native);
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

interface TableRestorePlan {
  name: TableName;
  rows: Record<string, unknown>[];
}

const TABLE_PRIMARY_KEY: Record<TableName, "id" | "key"> = {
  mastery_item: "id",
  mastery_event: "id",
  conversation: "id",
  turn: "id",
  learning_agent: "id",
  turn_annotation: "id",
  memory_proposal: "id",
  agent_job: "id",
  learning_project: "id",
  app_state: "key",
  can_do_goal: "id",
};

function restoreError(path: string, message: string): never {
  throw new Error(`Invalid Converloop backup at ${path}: ${message}`);
}

function validateNativeRows(
  name: TableName,
  rows: Record<string, unknown>[],
): void {
  const primaryKey = TABLE_PRIMARY_KEY[name];
  const ids = new Set<string>();
  rows.forEach((row, index) => {
    const id = row[primaryKey];
    if (typeof id !== "string" || !id.trim()) {
      restoreError(
        `tables.${name}[${index}].${primaryKey}`,
        "must be a non-empty string",
      );
    }
    if (ids.has(id)) {
      restoreError(
        `tables.${name}[${index}].${primaryKey}`,
        `duplicates "${id}"`,
      );
    }
    ids.add(id);
  });

  if (name === "mastery_item") {
    const keys = new Set<string>();
    rows.forEach((row, index) => {
      const scope = MasteryLanguageScopeSchema.safeParse(row.targetLanguage);
      if (!scope.success) {
        restoreError(
          `tables.mastery_item[${index}].targetLanguage`,
          scope.error.issues[0]?.message ?? "invalid target language scope",
        );
      }
      const key = MasteryKeySchema.safeParse(row.key);
      if (!key.success) {
        restoreError(
          `tables.mastery_item[${index}].key`,
          key.error.issues[0]?.message ?? "invalid mastery key",
        );
      }
      const scopedKey = `${scope.data}\u0000${key.data}`;
      if (keys.has(scopedKey)) {
        restoreError(
          `tables.mastery_item[${index}].key`,
          `duplicates mastery key "${key.data}" in target language "${scope.data}"`,
        );
      }
      keys.add(scopedKey);
      if (
        ![
          "vocab",
          "grammar",
          "collocation",
          "error_pattern",
          "expression_gap",
        ].includes(stringValue(row.type))
      ) {
        restoreError(
          `tables.mastery_item[${index}].type`,
          "has an unknown value",
        );
      }
      if (
        !["struggling", "learning", "known"].includes(stringValue(row.status))
      ) {
        restoreError(
          `tables.mastery_item[${index}].status`,
          "has an unknown value",
        );
      }
      if (
        row.statusOverride != null &&
        !["struggling", "learning", "known"].includes(
          stringValue(row.statusOverride),
        )
      ) {
        restoreError(
          `tables.mastery_item[${index}].statusOverride`,
          "has an unknown value",
        );
      }
      for (const count of ["seenCount", "errorCount"] as const) {
        if (
          typeof row[count] !== "number" ||
          !Number.isInteger(row[count]) ||
          row[count] < 0
        ) {
          restoreError(
            `tables.mastery_item[${index}].${count}`,
            "must be a non-negative integer",
          );
        }
      }
      if ((row.errorCount as number) > (row.seenCount as number)) {
        restoreError(
          `tables.mastery_item[${index}].errorCount`,
          "must not exceed seenCount",
        );
      }
    });
  }

  if (name === "mastery_event") {
    rows.forEach((row, index) => {
      const scope = MasteryLanguageScopeSchema.safeParse(row.targetLanguage);
      if (!scope.success) {
        restoreError(
          `tables.mastery_event[${index}].targetLanguage`,
          scope.error.issues[0]?.message ?? "invalid target language scope",
        );
      }
      const key = MasteryKeySchema.safeParse(row.key);
      if (!key.success) {
        restoreError(
          `tables.mastery_event[${index}].key`,
          key.error.issues[0]?.message ?? "invalid mastery key",
        );
      }
      if (
        !["error", "correct", "introduced", "gap"].includes(
          stringValue(row.kind),
        )
      ) {
        restoreError(
          `tables.mastery_event[${index}].kind`,
          "has an unknown value",
        );
      }
      if (!["tutor", "review", "manual"].includes(stringValue(row.source))) {
        restoreError(
          `tables.mastery_event[${index}].source`,
          "has an unknown value",
        );
      }
    });
  }

  if (name === "conversation") {
    rows.forEach((row, index) => {
      if (!stringValue(row.title).trim()) {
        restoreError(
          `tables.conversation[${index}].title`,
          "must be a non-empty string",
        );
      }
      if (!["practice", "learning_agent"].includes(stringValue(row.kind))) {
        restoreError(
          `tables.conversation[${index}].kind`,
          "has an unknown value",
        );
      }
    });
  }

  if (name === "turn") {
    rows.forEach((row, index) => {
      if (typeof row.userInput !== "string" || typeof row.reply !== "string") {
        restoreError(
          `tables.turn[${index}]`,
          "userInput and reply must be strings",
        );
      }
      if (
        row.conversationId != null &&
        (typeof row.conversationId !== "string" || !row.conversationId)
      ) {
        restoreError(
          `tables.turn[${index}].conversationId`,
          "must be null or a non-empty string",
        );
      }
    });
  }
}

function prepareRestorePlan(bundle: BackupBundle): TableRestorePlan[] {
  if (!isPlainRecord(bundle.tables)) {
    restoreError("tables", "must be an object");
  }
  const portableTables = new Set<TableName>([
    "mastery_item",
    "mastery_event",
    "conversation",
    "turn",
    "learning_project",
  ]);
  const plan: TableRestorePlan[] = [];
  for (const name of Object.keys(TABLES) as TableName[]) {
    if (bundle.restoreScope === "portable" && !portableTables.has(name)) {
      continue;
    }
    const included = owns(bundle.tables, name);
    if (bundle.restoreScope === "portable" && !included) {
      // Optional portable collections are platform extensions. Their absence
      // means "not in this backup", never "delete the desktop copy".
      continue;
    }
    const rawRows = included ? bundle.tables[name] : [];
    if (!Array.isArray(rawRows) || !rawRows.every(isPlainRecord)) {
      restoreError(`tables.${name}`, "must be an array of objects");
    }
    const rows = safeNativeRows(name, rawRows);
    validateNativeRows(name, rows);
    plan.push({ name, rows });
  }

  const byName = new Map(
    plan.map((entry) => [entry.name, entry.rows] as const),
  );
  const requirePortableReferences =
    bundle.restoreScope === "portable" ||
    bundle.preserveDeviceSettings === true;
  const conversations = byName.get("conversation");
  const turns = byName.get("turn");
  if (requirePortableReferences && conversations && turns) {
    const conversationIds = new Set(conversations.map((row) => row.id));
    const turnsById = new Map(turns.map((row) => [row.id, row] as const));
    turns.forEach((row, index) => {
      if (
        typeof row.conversationId === "string" &&
        !conversationIds.has(row.conversationId)
      ) {
        restoreError(
          `tables.turn[${index}].conversationId`,
          `references missing conversation "${row.conversationId}"`,
        );
      }
    });
    conversations.forEach((row, index) => {
      if (typeof row.summaryThroughId !== "string") return;
      const watermark = turnsById.get(row.summaryThroughId);
      if (!watermark || watermark.conversationId !== row.id) {
        restoreError(
          `tables.conversation[${index}].summaryThroughId`,
          `must reference a turn in conversation "${row.id}"`,
        );
      }
    });
  }

  const items = byName.get("mastery_item");
  const events = byName.get("mastery_event");
  if (requirePortableReferences && items && events) {
    const masteryKeys = new Set(
      items.map(
        (row) =>
          `${stringValue(row.targetLanguage)}\u0000${stringValue(row.key)}`,
      ),
    );
    events.forEach((row, index) => {
      const scopedKey = `${stringValue(row.targetLanguage)}\u0000${stringValue(row.key)}`;
      if (!masteryKeys.has(scopedKey)) {
        restoreError(
          `tables.mastery_event[${index}].key`,
          `references missing mastery item "${stringValue(row.key)}" in target language "${stringValue(row.targetLanguage)}"`,
        );
      }
    });
  }
  return plan;
}

async function readTableSnapshot(
  plan: TableRestorePlan[],
): Promise<TableRestorePlan[]> {
  const snapshot: TableRestorePlan[] = [];
  for (const { name } of plan) {
    const rows = (await db.select().from(TABLES[name])) as Record<
      string,
      unknown
    >[];
    snapshot.push({ name, rows });
  }
  return snapshot;
}

async function applyTablePlan(plan: TableRestorePlan[]): Promise<void> {
  if (isDesktopRuntime()) {
    await invoke("restore_backup_tables", { plan });
    return;
  }
  for (const { name, rows } of plan) {
    const table = TABLES[name];
    await db.delete(table);
    for (let index = 0; index < rows.length; index += 50) {
      const chunk = rows.slice(index, index + 50);
      if (chunk.length > 0) {
        // Rows round-trip Drizzle shapes; the per-table generic is not
        // expressible across this table union.
        await db.insert(table).values(chunk as never[]);
      }
    }
  }
}

function settingsSnapshot(): Map<string, string | null> {
  return new Map(
    RESTORE_SNAPSHOT_KEYS.map((key) => [key, localStorage.getItem(key)]),
  );
}

function restoreSettings(snapshot: ReadonlyMap<string, string | null>): void {
  for (const [key, value] of snapshot) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
}

function applyPortableLearningConfig(
  learningConfig: BackupBundle["portableLearningConfig"],
): void {
  if (!learningConfig) return;
  const raw = localStorage.getItem("lang-agent.config");
  let current: unknown;
  if (raw) {
    try {
      current = JSON.parse(raw);
    } catch {
      // A corrupt local value is device state, not a reason to discard the
      // portable learning identity. Start from the app's safe defaults below.
      current = loadConfig();
    }
  } else {
    current = loadConfig();
  }
  if (!isPlainRecord(current)) return;
  localStorage.setItem(
    "lang-agent.config",
    JSON.stringify({
      ...current,
      nativeLanguage: learningConfig.nativeLanguage,
      targetLanguage: learningConfig.targetLanguage,
      level: learningConfig.level,
    }),
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// The desktop bridge replaces all selected tables in one main-process SQLite
// transaction. Browser-only tests use the Drizzle fallback above; both paths
// still retain a preflight snapshot so profile/settings failures can restore the
// previous state as a second transaction.
export async function importBackupBundle(bundle: BackupBundle): Promise<void> {
  const plan = prepareRestorePlan(bundle);
  const [snapshot, previousProfile] = await Promise.all([
    readTableSnapshot(plan),
    readProfileRaw(),
  ]);
  const previousSettings = settingsSnapshot();
  let profileChanged = false;

  try {
    await applyTablePlan(plan);
    if (typeof bundle.profileMd === "string") {
      profileChanged = true;
      await writeProfile(bundle.profileMd);
    }
    if (bundle.preserveDeviceSettings) {
      applyPortableLearningConfig(bundle.portableLearningConfig);
      if (bundle.restoreScope === "full" && isPlainRecord(bundle.settings)) {
        replaceLocalSettings(bundle.settings, NATIVE_DESKTOP_BACKUP_KEYS);
      }
    } else if (isPlainRecord(bundle.settings)) {
      // Direct pre-registry native backups retain their historical restore
      // behavior, but unknown keys (including anything secret-like) are ignored.
      replaceLocalSettings(bundle.settings, LEGACY_RESTORE_KEYS);
    }
  } catch (error) {
    const rollbackErrors: string[] = [];
    try {
      await applyTablePlan(snapshot);
    } catch (rollbackError) {
      rollbackErrors.push(`database: ${errorText(rollbackError)}`);
    }
    if (profileChanged) {
      try {
        await writeProfile(previousProfile ?? "");
      } catch (rollbackError) {
        rollbackErrors.push(`profile: ${errorText(rollbackError)}`);
      }
    }
    try {
      restoreSettings(previousSettings);
    } catch (rollbackError) {
      rollbackErrors.push(`settings: ${errorText(rollbackError)}`);
    }
    if (rollbackErrors.length > 0) {
      throw new Error(
        `Backup restore failed: ${errorText(error)}. Automatic rollback also failed (${rollbackErrors.join("; ")})`,
      );
    }
    throw new Error(
      `Backup restore failed; the previous data was restored: ${errorText(error)}`,
    );
  }
}

// Reuse backup wire mappings, but never transfer the native extension or profile.
type SyncTables = BackupBundle["tables"];
function projectSync(
  tables: SyncTables,
  savedLookups: Awaited<ReturnType<typeof lookups>>,
) {
  const { conversations, turns, masteryItems, masteryEvents } =
    portableDataFromLegacy(
      {
        kind: BACKUP_KIND,
        version: BACKUP_VERSION,
        exportedAt: Date.now(),
        tables,
        profileMd: null,
        settings: {},
      },
      true,
    );
  for (const rows of [
    conversations,
    turns,
    masteryItems,
    masteryEvents,
    savedLookups,
  ])
    for (const row of rows) {
      for (const k of [
        "createdAt",
        "updatedAt",
        "lastSeenAt",
        "statusOverrideAt",
      ]) {
        const value = (row as Record<string, unknown>)[k];
        if (typeof value === "string")
          (row as Record<string, unknown>)[k] = value.replace(/\.\d+Z$/, "Z");
      }
    }
  for (const c of conversations) {
    c.summary = null;
    c.summaryThroughTurnID = null;
  }
  return { conversations, turns, masteryItems, masteryEvents, savedLookups };
}
export function decodeSync(
  data: ReturnType<typeof projectSync>,
  affected: string[] = [],
) {
  const savedLookups = lookupSchema.array().parse(data.savedLookups);
  const scopes = new Set(
    [...data.masteryItems, ...data.masteryEvents].map((r) =>
      MasteryLanguageScopeSchema.parse(r.targetLanguage),
    ),
  );
  const tables: SyncTables = {
    conversation: [],
    turn: [],
    mastery_item: [],
    mastery_event: [],
  };
  for (const scope of [null, ...scopes]) {
    const portable = validatePortableEnvelope({
      kind: PORTABLE_BACKUP_KIND,
      version: 1,
      source: { platform: "ios" },
      extensions: {},
      exportedAt: new Date().toISOString(),
      data: {
        profile: scope
          ? {
              id: "sync",
              nativeLanguage: "und",
              targetLanguage: scope,
              level: "A1",
              profileMarkdown: "",
              createdAt: new Date(0).toISOString(),
              updatedAt: new Date(0).toISOString(),
            }
          : null,
        conversations: scope ? [] : data.conversations,
        turns: scope ? [] : data.turns,
        masteryItems: data.masteryItems.filter(
          (r) => r.targetLanguage === scope,
        ),
        masteryEvents: data.masteryEvents.filter(
          (r) => r.targetLanguage === scope,
        ),
      },
    });
    const next = legacyBundleFromPortable(portable, new Set()).tables;
    for (const name of Object.keys(tables))
      tables[name] = tables[name].concat(next[name]);
  }
  const changed = new Set(affected);
  const events = new Map<string, MasteryEventLike[]>();
  for (const row of tables.mastery_event) {
    const key = JSON.stringify([row.targetLanguage, row.key]);
    const group = events.get(key) ?? [];
    group.push(row as unknown as MasteryEventLike);
    events.set(key, group);
  }
  for (const item of tables.mastery_item) {
    const group = events.get(JSON.stringify([item.targetLanguage, item.key]));
    if (!group?.some((e) => e.source !== "manual")) continue;
    const acc = foldMasteryAccounting(group);
    item.lastRetrievedAt = acc.lastRetrievedAt;
    if (changed.has(String(item.id)) && acc.seenCount >= Number(item.seenCount))
      Object.assign(item, acc);
  }
  return { tables, normalized: projectSync(tables, savedLookups) };
}
export type SyncPreview = {
  incoming: number;
  outgoing: number;
  deleted: number;
  conflicts: number;
};
export async function syncFolder(
  secret: string,
  approve: (info: SyncPreview) => Promise<boolean>,
) {
  const token = await invoke<string | null>("sync_begin");
  if (!token) return false;
  try {
    const tables: SyncTables = {};
    for (const name of [
      "conversation",
      "turn",
      "mastery_item",
      "mastery_event",
    ] as const) {
      tables[name] = safeNativeRows(name, await db.select().from(TABLES[name]));
    }
    const local = projectSync(tables, await lookups());
    const plan = await invoke<
      SyncPreview & { affected: string[]; merged: typeof local }
    >("sync_prepare", { token, secret, local });
    const decoded = decodeSync(plan.merged, plan.affected);
    if (!(await approve(plan))) return false;
    await invoke("sync_commit", { token, ...decoded });
    return true;
  } finally {
    await invoke("sync_cancel", { token });
  }
}
