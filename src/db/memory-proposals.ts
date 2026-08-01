import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { DataEditOperation } from "../agents/data-editor";
import { applyDataEditOperations } from "../data-edit";
import { emitAppEvent } from "../lib/app-events";
import { db } from "./client";
import { ensureLegacyConversationLanguageScope } from "./mastery-scope";
import {
  conversation,
  type MemoryProposal,
  memoryProposal,
  turn,
} from "./schema";

const OperationListSchema = z.array(DataEditOperation);

function parseOperations(json: string): DataEditOperation[] {
  const raw = JSON.parse(json) as unknown;
  return OperationListSchema.parse(raw);
}

export async function createMemoryProposal(input: {
  agentId: string;
  turnId?: string | null;
  summary: string;
  operations: DataEditOperation[];
}): Promise<string | null> {
  const operations = OperationListSchema.parse(input.operations);
  if (operations.length === 0) return null;
  const now = Date.now();
  const id = crypto.randomUUID();
  await db.insert(memoryProposal).values({
    id,
    createdAt: now,
    updatedAt: now,
    status: "pending",
    agentId: input.agentId,
    turnId: input.turnId ?? null,
    summary: input.summary.trim() || "Agent proposes updating learning data",
    operationsJson: JSON.stringify(operations),
    resultJson: null,
  });
  emitAppEvent("learning-data-changed", {
    turnId: input.turnId ?? undefined,
  });
  return id;
}

export async function listPendingMemoryProposals(
  turnId?: string | null,
): Promise<MemoryProposal[]> {
  const condition = turnId
    ? and(
        eq(memoryProposal.status, "pending"),
        eq(memoryProposal.turnId, turnId),
      )
    : eq(memoryProposal.status, "pending");
  return db
    .select()
    .from(memoryProposal)
    .where(condition)
    .orderBy(desc(memoryProposal.createdAt));
}

export async function listPendingMemoryProposalsForTargetLanguage(
  targetLanguage: string,
): Promise<MemoryProposal[]> {
  const scope = await ensureLegacyConversationLanguageScope(targetLanguage);
  const rows = await db
    .select({ proposal: memoryProposal })
    .from(memoryProposal)
    .innerJoin(turn, eq(memoryProposal.turnId, turn.id))
    .innerJoin(conversation, eq(turn.conversationId, conversation.id))
    .where(
      and(
        eq(memoryProposal.status, "pending"),
        eq(conversation.targetLanguage, scope),
      ),
    )
    .orderBy(desc(memoryProposal.createdAt));
  return rows.map((row) => row.proposal);
}

// Legacy conversation-scoped query kept for database/API compatibility. The
// current Learning Data view consumes the target-language-scoped queue above.
export async function listPendingMemoryProposalsForConversation(
  conversationId: string,
): Promise<MemoryProposal[]> {
  const rows = await db
    .select({ proposal: memoryProposal })
    .from(memoryProposal)
    .innerJoin(turn, eq(memoryProposal.turnId, turn.id))
    .where(
      and(
        eq(memoryProposal.status, "pending"),
        eq(turn.conversationId, conversationId),
      ),
    )
    .orderBy(desc(memoryProposal.createdAt));
  return rows.map((r) => r.proposal);
}

export function memoryProposalOperations(
  proposal: MemoryProposal,
): DataEditOperation[] {
  return parseOperations(proposal.operationsJson);
}

export async function applyMemoryProposal(id: string): Promise<{
  summary: string;
  applied: number;
  skipped: string[];
}> {
  const [row] = await db
    .select()
    .from(memoryProposal)
    .where(eq(memoryProposal.id, id))
    .limit(1);
  if (!row) throw new Error("Memory proposal not found");
  if (row.status !== "pending")
    throw new Error("This memory proposal has already been processed");
  if (!row.turnId) {
    throw new Error("Memory proposal is missing its source learning turn");
  }

  await ensureLegacyConversationLanguageScope();
  const [source] = await db
    .select({ targetLanguage: conversation.targetLanguage })
    .from(turn)
    .innerJoin(conversation, eq(turn.conversationId, conversation.id))
    .where(eq(turn.id, row.turnId))
    .limit(1);
  if (!source?.targetLanguage) {
    throw new Error("Memory proposal source language is unavailable");
  }

  const operations = parseOperations(row.operationsJson);
  const result = await applyDataEditOperations(
    operations,
    row.summary,
    source.targetLanguage,
  );
  await db
    .update(memoryProposal)
    .set({
      status: "applied",
      updatedAt: Date.now(),
      resultJson: JSON.stringify(result),
    })
    .where(eq(memoryProposal.id, id));
  emitAppEvent("learning-data-changed", { turnId: row.turnId });
  return result;
}

export async function dismissMemoryProposal(id: string): Promise<void> {
  await db
    .update(memoryProposal)
    .set({ status: "dismissed", updatedAt: Date.now() })
    .where(eq(memoryProposal.id, id));
  emitAppEvent("learning-data-changed", {});
}
