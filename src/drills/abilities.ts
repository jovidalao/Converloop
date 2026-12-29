import { BUILTIN_DRILL_IDS } from "./builtins";

/** Built-in drills and lessons by the ability they train, in display order. */
export const ABILITY_GROUPS = [
  {
    key: "listen",
    ids: [BUILTIN_DRILL_IDS.dictation, BUILTIN_DRILL_IDS.retell],
  },
  { key: "speak", ids: [BUILTIN_DRILL_IDS.scenario, BUILTIN_DRILL_IDS.debate] },
  {
    key: "phrase",
    ids: [
      BUILTIN_DRILL_IDS.translation,
      BUILTIN_DRILL_IDS.paraphrase,
      "builtin:expression_gap_review",
    ],
  },
  {
    key: "weak",
    ids: [
      BUILTIN_DRILL_IDS.weakItems,
      "builtin:grammar_review",
      "builtin:daily_review",
    ],
  },
] as const satisfies readonly { key: string; ids: readonly string[] }[];
