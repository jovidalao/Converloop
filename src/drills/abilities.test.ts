import { expect, it } from "vitest";
import { BUILTIN_LESSON_SEED_DISPLAY } from "../db/learning-agents";
import { ABILITY_GROUPS } from "./abilities";
import { BUILTIN_DRILL_SEEDS } from "./builtins";

it("files every built-in drill and lesson under exactly one ability", () => {
  expect(ABILITY_GROUPS.flatMap((group) => [...group.ids]).sort()).toEqual(
    [
      ...BUILTIN_DRILL_SEEDS.map((seed) => seed.id),
      ...Object.keys(BUILTIN_LESSON_SEED_DISPLAY),
    ].sort(),
  );
});
