import { desc, eq } from "drizzle-orm";
import { db } from "./client";
import { type CanDoGoal, canDoGoal } from "./schema";

export type { CanDoGoal };

export interface CanDoEvidence {
  stage: "baseline" | "transfer";
  note: string;
  createdAt: number;
}

function parseEvidence(json: string): CanDoEvidence[] {
  try {
    const value = JSON.parse(json) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter(
      (item): item is CanDoEvidence =>
        !!item &&
        typeof item === "object" &&
        ((item as CanDoEvidence).stage === "baseline" ||
          (item as CanDoEvidence).stage === "transfer") &&
        typeof (item as CanDoEvidence).note === "string" &&
        typeof (item as CanDoEvidence).createdAt === "number",
    );
  } catch {
    return [];
  }
}

export function canDoEvidence(goal: CanDoGoal): CanDoEvidence[] {
  return parseEvidence(goal.evidenceJson);
}

export async function createCanDoGoals(
  projectId: string,
  goals: {
    title: string;
    description: string;
    baselineTask: string;
    transferTask: string;
  }[],
): Promise<string[]> {
  const now = Date.now();
  const ids: string[] = [];
  for (const goal of goals) {
    const id = crypto.randomUUID();
    await db.insert(canDoGoal).values({
      id,
      projectId,
      title: goal.title.trim(),
      description: goal.description.trim(),
      baselineTask: goal.baselineTask.trim(),
      transferTask: goal.transferTask.trim(),
      status: "active",
      evidenceJson: "[]",
      createdAt: now,
      updatedAt: now,
    });
    ids.push(id);
  }
  return ids;
}

export async function listCanDoGoals(): Promise<CanDoGoal[]> {
  return db.select().from(canDoGoal).orderBy(desc(canDoGoal.updatedAt));
}

export async function recordCanDoEvidence(
  id: string,
  stage: CanDoEvidence["stage"],
  note: string,
): Promise<void> {
  const [goal] = await db
    .select()
    .from(canDoGoal)
    .where(eq(canDoGoal.id, id))
    .limit(1);
  if (!goal) return;
  const evidence = canDoEvidence(goal);
  evidence.push({
    stage,
    note:
      note.trim() ||
      (stage === "baseline" ? goal.baselineTask : goal.transferTask),
    createdAt: Date.now(),
  });
  await db
    .update(canDoGoal)
    .set({
      evidenceJson: JSON.stringify(evidence),
      status: stage === "transfer" ? "achieved" : goal.status,
      updatedAt: Date.now(),
    })
    .where(eq(canDoGoal.id, id));
}

export async function setCanDoGoalStatus(
  id: string,
  status: CanDoGoal["status"],
): Promise<void> {
  await db
    .update(canDoGoal)
    .set({ status, updatedAt: Date.now() })
    .where(eq(canDoGoal.id, id));
}
