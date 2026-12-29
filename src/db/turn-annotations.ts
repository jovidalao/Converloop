import { and, desc, eq, sql } from "drizzle-orm";
import { emitAppEvent } from "../lib/app-events";
import { db } from "./client";
import { ensureLegacyConversationLanguageScope } from "./mastery-scope";
import {
  conversation,
  type TurnAnnotation,
  turn,
  turnAnnotation,
} from "./schema";

export interface LearningDataAnnotation extends TurnAnnotation {
  conversationId: string;
  conversationTitle: string;
  turnCreatedAt: number;
}

function payloadJson(payload: unknown): string | null {
  if (payload == null) return null;
  return JSON.stringify(payload);
}

export async function createTurnAnnotation(input: {
  turnId: string;
  agentId: string;
  title: string;
  bodyMd: string;
  payload?: unknown;
}): Promise<string> {
  const id = crypto.randomUUID();
  await db.insert(turnAnnotation).values({
    id,
    turnId: input.turnId,
    agentId: input.agentId,
    title: input.title.trim() || "Observation",
    bodyMd: input.bodyMd.trim(),
    payloadJson: payloadJson(input.payload),
    createdAt: Date.now(),
  });
  emitAppEvent("learning-data-changed", { turnId: input.turnId });
  return id;
}

// Conversation-scoped compatibility query used by older callers and imports.
export async function listTurnAnnotationsForConversation(
  conversationId: string,
): Promise<TurnAnnotation[]> {
  const rows = await db
    .select({ annotation: turnAnnotation })
    .from(turnAnnotation)
    .innerJoin(turn, eq(turnAnnotation.turnId, turn.id))
    .where(eq(turn.conversationId, conversationId))
    .orderBy(desc(turnAnnotation.createdAt));
  return rows.map((r) => r.annotation);
}

// Learning Data is the single review surface for observer output. Include just
// enough source metadata to make each note auditable without reopening the old
// conversation-side Coach panel.
export async function listRecentLearningDataAnnotations(
  targetLanguage: string,
  limit = 50,
  offset = 0,
): Promise<LearningDataAnnotation[]> {
  const scope = await ensureLegacyConversationLanguageScope(targetLanguage);
  const rows = await db
    .select({
      id: turnAnnotation.id,
      turnId: turnAnnotation.turnId,
      agentId: turnAnnotation.agentId,
      title: turnAnnotation.title,
      bodyMd: turnAnnotation.bodyMd,
      payloadJson: turnAnnotation.payloadJson,
      createdAt: turnAnnotation.createdAt,
      conversationId: conversation.id,
      conversationTitle: conversation.title,
      turnCreatedAt: turn.createdAt,
    })
    .from(turnAnnotation)
    .innerJoin(turn, eq(turnAnnotation.turnId, turn.id))
    .innerJoin(conversation, eq(turn.conversationId, conversation.id))
    .where(eq(conversation.targetLanguage, scope))
    .orderBy(desc(turnAnnotation.createdAt))
    .limit(Math.max(1, Math.min(200, Math.floor(limit))))
    .offset(Math.max(0, Math.floor(offset)));
  return rows;
}

// Reports belong to the last completed turn. Existing turn cleanup, language
// filtering and backup policies therefore apply even when a chat is edited.
const SCENE_REPORT = "builtin:scene-report";
export async function savedSceneReport(conversationId: string, turnId: string) {
  const [entry] = await db
    .select({ text: turnAnnotation.bodyMd })
    .from(turnAnnotation)
    .innerJoin(turn, eq(turn.id, turnAnnotation.turnId))
    .where(
      and(
        eq(turn.conversationId, conversationId),
        eq(turn.id, turnId),
        eq(turnAnnotation.agentId, SCENE_REPORT),
      ),
    )
    .limit(1);
  return entry?.text;
}

export async function saveSceneReport(
  conversationId: string,
  turnId: string,
  title: string,
  report: string,
) {
  // INSERT ... SELECT prevents a late model response recreating a deleted note.
  await db.run(sql`INSERT INTO turn_annotation (id,turn_id,agent_id,title,body_md,created_at)
 SELECT ${`scene-report:${turnId}`},id,${SCENE_REPORT},${title},${report},${Date.now()}
 FROM turn WHERE id=${turnId} AND conversation_id=${conversationId}
 AND exclude_from_context=0 AND copied_from_turn_id IS NULL
 ON CONFLICT(id) DO NOTHING`);
  emitAppEvent("learning-data-changed", { turnId });
}
