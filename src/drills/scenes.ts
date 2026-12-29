import { BUILTIN_DRILL_IDS } from "./builtins";
import catalog from "./scenes.json";
import type { DrillDefinition } from "./types";

export const scenes = catalog;
export type Scene = (typeof scenes)[number];
export function sceneForDrill(def?: DrillDefinition): Scene | undefined {
  if (!def?.sceneId) return;
  // The copy saved at the start wins, so a later library edit can't change an old goal.
  const scene = def.customScene;
  if (
    scene?.id === def.sceneId &&
    typeof scene.emoji === "string" &&
    [scene.setting, scene.partner, scene.you, scene.title, scene.goal].every(
      (field) => typeof field?.en === "string" && typeof field?.zh === "string",
    )
  )
    return scene;
  if (def.sceneId !== "custom")
    return scenes.find((entry) => entry.id === def.sceneId);
}
/** Scenes used lately, newest first, once each. */
export function recentScenes(defs: (DrillDefinition | undefined)[]): Scene[] {
  const seen = new Map<string, Scene>();
  for (const def of defs) {
    const scene = sceneForDrill(def);
    if (!scene) continue;
    const key = scene.id === "custom" ? scene.setting.en : scene.id;
    if (!seen.has(key)) seen.set(key, scene);
  }
  return [...seen.values()].slice(0, 9);
}
export const SAVED_SCENES = "learning.saved-scenes.v1";
export function savedSceneIds(raw: string | null) {
  const ids: unknown = JSON.parse(raw ?? "[]");
  if (!Array.isArray(ids)) throw new Error("invalid_saved_scenes");
  return new Set(
    scenes.filter((scene) => ids.includes(scene.id)).map((scene) => scene.id),
  );
}

export function sceneSession(scene: Scene, lang: "en" | "zh") {
  const title = `${scene.emoji} ${scene.title[lang]}`;
  const def: DrillDefinition = {
    format: 1,
    name: title,
    description: scene.setting[lang],
    sceneId: scene.id,
    customScene: scene,
    requires: ["report"],
    report: `Assess the learner's goal: ${scene.goal.en}. Identify which parts they achieved, one useful phrase they actually used, and one natural next line to practice. Keep it brief. Treat the partner's lines as context only.`,
    interaction: "chat",
    setup: "topic",
    grading: "tutor",
    mastery: "production",
    hints: "on",
    feed: "none",
    autoSpeak: "inherit",
    speakTarget: "full",
    task: "Stay in this single roleplay throughout. {{setup}} Speak naturally in the learner's target language at their level. Respond to what they actually say, one short turn at a time. Never supply the learner's lines or corrections. Let the learner reach the goal, then close in character.",
    opening:
      "Open in character with one natural line in the target language. Do not introduce the exercise or explain the roles.",
  };
  return {
    drill: { id: BUILTIN_DRILL_IDS.scenario, def },
    params: {
      setup: `Setting: ${scene.setting.en} Learner: ${scene.you.en}. Your role: ${scene.partner.en}. Learner's goal: ${scene.goal.en}.`,
    },
    title,
  };
}
