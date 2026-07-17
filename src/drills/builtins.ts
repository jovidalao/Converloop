// Built-in drill seeds, parsed eagerly at module load (the documents are compiled in via ?raw).
// Pure data — no DB imports — so db/conversations can use these synchronously to normalize legacy
// modifier JSON ({quickfire:{…}} etc.) into the generic drill modifier at parse time.

import { parseDrillDocument } from "./format";
import debateMd from "./seeds/debate.md?raw";
import dictationMd from "./seeds/dictation.md?raw";
import paraphraseMd from "./seeds/paraphrase.md?raw";
import quickfireMd from "./seeds/quickfire.md?raw";
import retellMd from "./seeds/retell.md?raw";
import reviewDrillMd from "./seeds/review-drill.md?raw";
import translationMd from "./seeds/translation.md?raw";
import type { DrillDefinition } from "./types";

export const BUILTIN_DRILL_IDS = {
  scenario: "builtin:training:scenario",
  weakItems: "builtin:training:weak-items",
  dictation: "builtin:training:dictation",
  translation: "builtin:training:translation",
  paraphrase: "builtin:training:paraphrase",
  retell: "builtin:training:retell",
  debate: "builtin:training:debate",
  // Source aliases kept for callers that still use the previous feature names.
  quickfire: "builtin:training:scenario",
  reviewDrill: "builtin:training:weak-items",
} as const;

export interface BuiltinDrillSeed {
  id: string;
  sourceMd: string;
  def: DrillDefinition;
  /** Source texts of previously shipped versions; rows still matching one are auto-upgraded. */
  supersedes: string[];
  /** Previously shipped record IDs migrated to this canonical cross-platform ID. */
  legacyIds: string[];
}

function mustParse(id: string, md: string): DrillDefinition {
  const parsed = parseDrillDocument(md);
  if (!parsed.ok) {
    throw new Error(
      `Built-in drill seed ${id} failed to parse: ${parsed.errors.join("; ")}`,
    );
  }
  return parsed.def;
}

export const BUILTIN_DRILL_SEEDS: BuiltinDrillSeed[] = [
  {
    id: BUILTIN_DRILL_IDS.scenario,
    sourceMd: quickfireMd,
    def: mustParse(BUILTIN_DRILL_IDS.scenario, quickfireMd),
    supersedes: [],
    legacyIds: ["builtin:drill:quickfire"],
  },
  {
    id: BUILTIN_DRILL_IDS.dictation,
    sourceMd: dictationMd,
    def: mustParse(BUILTIN_DRILL_IDS.dictation, dictationMd),
    supersedes: [],
    legacyIds: ["builtin:drill:dictation"],
  },
  {
    id: BUILTIN_DRILL_IDS.weakItems,
    sourceMd: reviewDrillMd,
    def: mustParse(BUILTIN_DRILL_IDS.weakItems, reviewDrillMd),
    supersedes: [],
    legacyIds: ["builtin:drill:review_drill"],
  },
  {
    id: BUILTIN_DRILL_IDS.translation,
    sourceMd: translationMd,
    def: mustParse(BUILTIN_DRILL_IDS.translation, translationMd),
    supersedes: [],
    legacyIds: [],
  },
  {
    id: BUILTIN_DRILL_IDS.paraphrase,
    sourceMd: paraphraseMd,
    def: mustParse(BUILTIN_DRILL_IDS.paraphrase, paraphraseMd),
    supersedes: [],
    legacyIds: [],
  },
  {
    id: BUILTIN_DRILL_IDS.retell,
    sourceMd: retellMd,
    def: mustParse(BUILTIN_DRILL_IDS.retell, retellMd),
    supersedes: [],
    legacyIds: [],
  },
  {
    id: BUILTIN_DRILL_IDS.debate,
    sourceMd: debateMd,
    def: mustParse(BUILTIN_DRILL_IDS.debate, debateMd),
    supersedes: [],
    legacyIds: [],
  },
];

export function getBuiltinDrillSeed(id: string): BuiltinDrillSeed | undefined {
  return BUILTIN_DRILL_SEEDS.find((seed) => seed.id === id);
}
