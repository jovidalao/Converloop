import { describe, expect, it } from "vitest";
import {
  foldMasteryAccounting,
  type MasteryEventLike,
} from "../db/mastery-logic";
import {
  recentScenes,
  savedSceneIds,
  sceneForDrill,
  sceneSession,
  scenes,
} from "./scenes";

describe("scene library", () => {
  it("keeps a unique bilingual library and snapshots the roles and goal", () => {
    expect(new Set(scenes.map((s) => s.id)).size).toBe(54);
    expect(new Set(scenes.map((s) => s.category)).size).toBe(9);
    for (const scene of scenes) {
      const { params, drill, title } = sceneSession(scene, "zh");
      expect(title).toContain(scene.title.zh);
      expect(params.setup).toContain(scene.goal.en);
      expect(params.setup).toContain(scene.partner.en);
      expect(drill.def.report).toContain(scene.goal.en);
      expect(drill.def.sceneId).toBe(scene.id);
      expect(drill.def.task).toContain("{{setup}}");
    }
    expect([...savedSceneIds('["coffee","coffee","unknown"]')]).toEqual([
      "coffee",
    ]);
  });
});
describe("conversation evidence", () => {
  function status(ids: string[]) {
    return foldMasteryAccounting(
      ids.map(
        (id, createdAt): MasteryEventLike => ({
          createdAt,
          kind: id === "miss" ? "error" : "correct",
          source: "tutor",
          payloadJson: JSON.stringify({
            practiceConversationId: id,
            evidence_context: { assistance: id === "copied" ? "copy" : "none" },
          }),
        }),
      ),
    ).status;
  }
  it("requires three distinct successful conversations", () => {
    expect(status(["a", "a", "a"])).toBe("learning");
    expect(status(["a", "b", "copied"])).toBe("learning");
    expect(status(["a", "b", "c"])).toBe("known");
    expect(status(["a", "b", "c", "miss"])).toBe("struggling");
    expect(status(["a", "b", "miss", "c", "d"])).toBe("learning");
    expect(status(["a", "b", "miss", "c", "d", "e"])).toBe("known");
  });
});
it("preserves already learned items when legacy history gains a scoped success", () => {
  const events: MasteryEventLike[] = [1, 2, 3, 4].map((createdAt) => ({
    createdAt,
    source: "tutor",
    kind: "correct",
    payloadJson: createdAt === 4 ? '{"practiceConversationId":"a"}' : null,
  }));
  expect(foldMasteryAccounting(events).status).toBe("known");
});

it("reopens a custom scene from its snapshot and ignores incomplete imported snapshots", () => {
  const scene = {
    ...scenes[0],
    id: "custom",
    category: "custom",
    goal: { en: "Reschedule a visit", zh: "改约" },
  };
  const { drill } = sceneSession(scene, "zh");
  const restored = JSON.parse(JSON.stringify(drill.def));
  expect(sceneForDrill(restored)).toEqual(scene);
  delete restored.customScene.partner;
  expect(sceneForDrill(restored)).toBeUndefined();
  expect(sceneForDrill(sceneSession(scenes[0], "en").drill.def)).toEqual(
    scenes[0],
  );
});

it("keeps the goal a scene was started with, and lists recent scenes once", () => {
  const [a, b] = scenes;
  const old = sceneSession({ ...a, goal: { en: "Old", zh: "旧目标" } }, "zh");
  expect(sceneForDrill(old.drill.def)?.goal.zh).toBe("旧目标");
  const defs = [b, a, b].map((scene) => sceneSession(scene, "zh").drill.def);
  expect(recentScenes([undefined, ...defs]).map((s) => s.id)).toEqual([
    b.id,
    a.id,
  ]);
});
