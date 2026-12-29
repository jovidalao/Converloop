import { stringify as stringifyYaml } from "yaml";
import { z } from "zod";
import {
  DRILL_FORMAT,
  type DrillParseResult,
  parseDrillDocument,
} from "./format";
import type { DrillRecord } from "./store";
import type { DrillDefinition } from "./types";

export const TRAINING_PACKAGE_FORMAT = "converloop/training@1";

const LocaleOverride = z
  .object({
    name: z.string().min(1).max(80).optional(),
    description: z.string().min(1).max(240).optional(),
    intro: z.string().min(1).max(600).optional(),
  })
  .strip();

const CanonicalTraining = z
  .object({
    format: z.literal(TRAINING_PACKAGE_FORMAT),
    id: z.string().min(1).max(160),
    name: z.string().min(1).max(80),
    description: z.string().min(1).max(240),
    intro: z.string().max(600).optional(),
    icon: z.string().max(40).optional(),
    locales: z.record(z.string(), LocaleOverride).optional(),
    requires: z.array(z.string().min(1).max(80)).default([]),
    behavior: z.object({
      interaction: z.enum(["chat", "say-hidden"]),
      setup: z.enum(["none", "topic", "review-items"]),
      grading: z.enum(["tutor", "standard-answer", "none"]),
      mastery: z.enum(["production", "review", "listening", "none"]),
      hints: z.enum(["on", "off"]),
      feed: z.enum(["none", "listening-words"]),
      autoSpeak: z.enum(["inherit", "always", "never"]),
      speakTarget: z.enum(["full", "last-line"]),
    }),
    prompts: z.object({
      task: z.string().min(1),
      opening: z.string().min(1),
      setup: z.string().optional(),
      observer: z.string().optional(),
      report: z.string().optional(),
    }),
    permissions: z
      .object({
        observerScopes: z.array(z.string()).default([]),
        observerWriteback: z.enum(["none", "propose"]).default("none"),
        turnActions: z.array(z.string()).optional(),
      })
      .default({ observerScopes: [], observerWriteback: "none" }),
    extensions: z
      .object({
        desktop: z
          .object({ sourceMarkdown: z.string().min(1) })
          .strip()
          .optional(),
      })
      .strip()
      .optional(),
  })
  .strip();

const IosTrainingSpec = z
  .object({
    version: z.number().int().optional(),
    name: z.string().optional(),
    summary: z.string().optional(),
    persona: z.string().optional(),
    opening: z.string().optional(),
    contextSources: z.array(z.string()).optional(),
    autoSpeak: z.enum(["follows_global", "always", "never"]).optional(),
    autoSpeakReplies: z.boolean().optional(),
    speakLastLineOnly: z.boolean().optional(),
    hideAssistantReplies: z.boolean().optional(),
    showsReplyHint: z.boolean().optional(),
    correctsLearnerReplies: z.boolean().optional(),
  })
  .passthrough();

const IosPackage = z.object({
  type: z.literal("converloop.package"),
  version: z.number().int(),
  agents: z.array(
    z
      .object({
        name: z.string().min(1),
        description: z.string().default(""),
        prompt: z.string().default(""),
        kind: z.string(),
        source_markdown: z.string().nullable().optional(),
        icon: z.string().nullable().optional(),
      })
      .passthrough(),
  ),
});

export interface TrainingImportCandidate {
  name: string;
  description: string;
  sourceMd: string;
  def: DrillDefinition;
  sourceFormat: "canonical" | "desktop-legacy" | "ios-v2";
  warnings: string[];
}

function assertParsed(
  result: DrillParseResult,
  prefix: string,
): Extract<DrillParseResult, { ok: true }> {
  if (result.ok) return result;
  throw new Error(`${prefix}: ${result.errors.join(" ")}`);
}

function bodySections(def: z.infer<typeof CanonicalTraining>): string {
  const sections = [
    ["Task", def.prompts.task],
    ["Opening", def.prompts.opening],
    ["Setup", def.prompts.setup],
    ["Observer", def.prompts.observer],
    ["Report", def.prompts.report],
  ] as const;
  return sections
    .filter(([, body]) => body?.trim())
    .map(([title, body]) => `# ${title}\n\n${body?.trim()}`)
    .join("\n\n");
}

function canonicalToMarkdown(
  training: z.infer<typeof CanonicalTraining>,
): string {
  const frontmatter = stringifyYaml({
    format: DRILL_FORMAT,
    name: training.name,
    description: training.description,
    ...(training.intro ? { intro: training.intro } : {}),
    ...(training.icon ? { icon: training.icon } : {}),
    ...(training.locales ? { locales: training.locales } : {}),
    ...(training.requires.length > 0 ? { requires: training.requires } : {}),
    ...training.behavior,
    ...(training.prompts.observer
      ? {
          observer: {
            scopes: training.permissions.observerScopes,
            writeback: training.permissions.observerWriteback,
          },
        }
      : {}),
    ...(training.permissions.turnActions
      ? { turnActions: training.permissions.turnActions }
      : {}),
  }).trim();
  return `---\n${frontmatter}\n---\n\n${bodySections(training)}\n`;
}

function sameCanonicalBehavior(
  parsed: DrillDefinition,
  canonical: z.infer<typeof CanonicalTraining>,
): boolean {
  return (
    parsed.name === canonical.name &&
    parsed.description === canonical.description &&
    parsed.interaction === canonical.behavior.interaction &&
    parsed.setup === canonical.behavior.setup &&
    parsed.grading === canonical.behavior.grading &&
    parsed.mastery === canonical.behavior.mastery &&
    parsed.hints === canonical.behavior.hints &&
    parsed.feed === canonical.behavior.feed &&
    parsed.autoSpeak === canonical.behavior.autoSpeak &&
    parsed.speakTarget === canonical.behavior.speakTarget
  );
}

function candidateFromCanonical(raw: unknown): TrainingImportCandidate {
  const canonical = CanonicalTraining.parse(raw);
  const extension = canonical.extensions?.desktop?.sourceMarkdown;
  if (extension) {
    const parsedExtension = parseDrillDocument(extension);
    if (
      parsedExtension.ok &&
      sameCanonicalBehavior(parsedExtension.def, canonical)
    ) {
      return {
        name: canonical.name,
        description: canonical.description,
        sourceMd: extension,
        def: parsedExtension.def,
        sourceFormat: "canonical",
        warnings: parsedExtension.warnings,
      };
    }
  }
  const sourceMd = canonicalToMarkdown(canonical);
  const parsed = assertParsed(
    parseDrillDocument(sourceMd),
    "Canonical training could not be represented on desktop",
  );
  return {
    name: canonical.name,
    description: canonical.description,
    sourceMd,
    def: parsed.def,
    sourceFormat: "canonical",
    warnings: parsed.warnings,
  };
}

function iOSSpecToCanonical(
  entry: z.infer<typeof IosPackage>["agents"][number],
  index: number,
): z.infer<typeof CanonicalTraining> {
  const source = entry.source_markdown?.trim() ?? "";
  let sourceJson: unknown = {};
  if (source) {
    try {
      sourceJson = JSON.parse(source);
    } catch {
      throw new Error(
        `iOS training "${entry.name}" has an invalid TrainingSpec.`,
      );
    }
  }
  const decoded = IosTrainingSpec.safeParse(sourceJson);
  if (!decoded.success) {
    throw new Error(
      `iOS training "${entry.name}" has an invalid TrainingSpec.`,
    );
  }
  const spec = decoded.data;
  const task = spec.persona?.trim() || entry.prompt.trim();
  if (!task) throw new Error(`iOS training "${entry.name}" has no prompt.`);
  const hidden = spec.hideAssistantReplies ?? false;
  const looksLikeExactDictation =
    hidden && /dictation|type exactly|word for word|逐字|听写/i.test(task);
  const autoSpeak =
    spec.autoSpeak === "always" || spec.autoSpeakReplies === true
      ? "always"
      : spec.autoSpeak === "never"
        ? "never"
        : "inherit";
  return CanonicalTraining.parse({
    format: TRAINING_PACKAGE_FORMAT,
    id: `ios-import:${index + 1}`,
    name: spec.name?.trim() || entry.name,
    description: spec.summary?.trim() || entry.description || entry.name,
    icon: entry.icon ?? undefined,
    requires: [],
    behavior: {
      interaction: hidden ? "say-hidden" : "chat",
      setup: "none",
      grading: spec.correctsLearnerReplies
        ? looksLikeExactDictation
          ? "standard-answer"
          : "tutor"
        : "none",
      mastery: spec.correctsLearnerReplies
        ? looksLikeExactDictation
          ? "listening"
          : "production"
        : "none",
      hints: spec.showsReplyHint ? "on" : "off",
      feed: "none",
      autoSpeak,
      speakTarget: spec.speakLastLineOnly ? "last-line" : "full",
    },
    prompts: {
      task,
      opening:
        spec.opening?.trim() ||
        "Begin the training now and give the first task immediately.",
    },
    permissions: { observerScopes: [], observerWriteback: "none" },
  });
}

function candidatesFromIosPackage(raw: unknown): TrainingImportCandidate[] {
  const pkg = IosPackage.parse(raw);
  const drills = pkg.agents.filter((agent) => agent.kind === "drill");
  if (drills.length === 0)
    throw new Error("This iOS package contains no training.");
  return drills.map((entry, index) => {
    const source = entry.source_markdown?.trim();
    if (source?.startsWith("---")) {
      const parsed = assertParsed(
        parseDrillDocument(source),
        `iOS training "${entry.name}" contains an invalid legacy document`,
      );
      return {
        name: parsed.def.name,
        description: parsed.def.description,
        sourceMd: source,
        def: parsed.def,
        sourceFormat: "ios-v2",
        warnings: parsed.warnings,
      };
    }
    const canonical = iOSSpecToCanonical(entry, index);
    const candidate = candidateFromCanonical(canonical);
    return { ...candidate, sourceFormat: "ios-v2" };
  });
}

export function parseTrainingImport(raw: string): TrainingImportCandidate[] {
  const text = raw.trim();
  if (!text) throw new Error("Training file is empty.");
  if (text.startsWith("---")) {
    const parsed = assertParsed(
      parseDrillDocument(text),
      "Legacy desktop training is invalid",
    );
    return [
      {
        name: parsed.def.name,
        description: parsed.def.description,
        sourceMd: text,
        def: parsed.def,
        sourceFormat: "desktop-legacy",
        warnings: parsed.warnings,
      },
    ];
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(
      `Expected ${TRAINING_PACKAGE_FORMAT} JSON, an iOS package, or a legacy drill Markdown document.`,
    );
  }
  if (json && typeof json === "object" && !Array.isArray(json)) {
    const record = json as Record<string, unknown>;
    if (record.format === TRAINING_PACKAGE_FORMAT) {
      return [candidateFromCanonical(record)];
    }
    if (record.type === "converloop.package" && record.version === 2) {
      return candidatesFromIosPackage(record);
    }
  }
  throw new Error(
    "This file does not contain a supported Converloop training.",
  );
}

export function buildTrainingPackage(record: DrillRecord): string {
  const def = record.def;
  const canonical = CanonicalTraining.parse({
    format: TRAINING_PACKAGE_FORMAT,
    id: record.id,
    name: def.name,
    description: def.description,
    intro: def.intro,
    icon: def.icon,
    locales: def.locales,
    requires: def.requires,
    behavior: {
      interaction: def.interaction,
      setup: def.setup,
      grading: def.grading,
      mastery: def.mastery,
      hints: def.hints,
      feed: def.feed,
      autoSpeak: def.autoSpeak,
      speakTarget: def.speakTarget,
    },
    prompts: {
      task: def.task,
      opening: def.opening,
      setup: def.setupGuidance,
      observer: def.observer,
      report: def.report,
    },
    permissions: {
      observerScopes: def.observerScopes ?? [],
      observerWriteback: def.observerWriteback ?? "none",
      turnActions: def.turnActions,
    },
    extensions: { desktop: { sourceMarkdown: record.sourceMd } },
  });
  return JSON.stringify(canonical, null, 2);
}
