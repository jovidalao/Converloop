import { and, asc, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { TutorAnalysis } from "../agents/schema";
import { db } from "./client";
import {
  getPersonaAgent,
  type PersonaAgentMeta,
  type PersonaConversationPace,
  type PersonaRegister,
  touchPersonaAgent,
} from "./persona-agents";
import {
  type ChatMessage,
  type ConversationParticipant,
  chatMessage,
  conversation,
  conversationParticipant,
  turn,
} from "./schema";
import { parseTurnFeedback, persistTurn, updateTurnReply } from "./turns";

const DEFAULT_CONVERSATION_TITLE = "New conversation";

export type ConversationParticipantMeta = ConversationParticipant;
export type PersonaChatMessage = ChatMessage;

export interface PersonaSnapshot {
  id: string;
  name: string;
  icon: string;
  description: string;
  prompt: string;
  accent: string;
  register: PersonaRegister;
  conversationPace: PersonaConversationPace;
  edgeVoice: string | null;
  mimoVoice: string | null;
  speechRate: number;
}

export interface ResolvedConversationParticipant
  extends ConversationParticipantMeta {
  persona: PersonaSnapshot;
  livePersona: PersonaAgentMeta | null;
}

export interface PersonaReplyMessage {
  id: string;
  personaAgentId: string;
  text: string;
  createdAt: number;
  sortOrder: number;
}

export interface PersonaExchange {
  id: string;
  createdAt: number;
  userText: string;
  displayText?: string;
  personaMessages: PersonaReplyMessage[];
  analysis: TutorAnalysis | null;
  analysisProse: string | null;
  analysisDiagnostic: string | null;
  excludeFromContext: boolean;
  copiedFromTurnId?: string;
}

export function snapshotPersona(
  persona: Pick<
    PersonaAgentMeta,
    | "id"
    | "name"
    | "icon"
    | "description"
    | "prompt"
    | "accent"
    | "register"
    | "conversationPace"
    | "edgeVoice"
    | "mimoVoice"
    | "speechRate"
  >,
): PersonaSnapshot {
  return {
    id: persona.id,
    name: persona.name,
    icon: persona.icon,
    description: persona.description,
    prompt: persona.prompt,
    accent: persona.accent,
    register: persona.register,
    conversationPace: persona.conversationPace,
    edgeVoice: persona.edgeVoice,
    mimoVoice: persona.mimoVoice,
    speechRate: persona.speechRate,
  };
}

function stringValue(
  value: unknown,
  fallback: string,
  allowEmpty = false,
): string {
  return typeof value === "string" && (allowEmpty || value.trim())
    ? value
    : fallback;
}

export function parseParticipantSnapshot(
  json: string,
  fallbackId: string,
): PersonaSnapshot {
  let value: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(json) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      value = parsed as Record<string, unknown>;
    }
  } catch {
    // A corrupt snapshot must not make historical conversations unreadable.
  }
  const register = ["casual", "neutral", "formal"].includes(
    String(value.register),
  )
    ? (value.register as PersonaRegister)
    : "casual";
  const conversationPace = ["relaxed", "balanced", "brisk"].includes(
    String(value.conversationPace),
  )
    ? (value.conversationPace as PersonaConversationPace)
    : "balanced";
  return {
    id: stringValue(value.id, fallbackId),
    name: stringValue(value.name, "Unknown persona"),
    icon: stringValue(value.icon, "?"),
    description: stringValue(value.description, ""),
    prompt: stringValue(value.prompt, "Continue the conversation naturally."),
    accent: stringValue(value.accent, "", true),
    register,
    conversationPace,
    edgeVoice:
      typeof value.edgeVoice === "string" && value.edgeVoice.trim()
        ? value.edgeVoice
        : null,
    mimoVoice:
      typeof value.mimoVoice === "string" && value.mimoVoice.trim()
        ? value.mimoVoice
        : null,
    speechRate:
      typeof value.speechRate === "number" && Number.isFinite(value.speechRate)
        ? Math.round(Math.min(100, Math.max(-50, value.speechRate)))
        : 0,
  };
}

export function validateParticipantIds(
  ids: string[],
  group: boolean,
): string[] {
  const normalized = ids.map((id) => id.trim()).filter(Boolean);
  if (new Set(normalized).size !== normalized.length) {
    throw new Error("Personas must be unique");
  }
  if (normalized.length === 0) {
    throw new Error("A conversation requires a persona");
  }
  if (normalized.length > 4) {
    throw new Error("A conversation supports at most 4 personas");
  }
  if (group && normalized.length < 2) {
    throw new Error("Group chats require 2 to 4 personas");
  }
  if (!group && normalized.length !== 1) {
    throw new Error("Single conversations require exactly one persona");
  }
  return normalized;
}

export function memoryEligibleMembers(
  participants: ConversationParticipantMeta[],
): ConversationParticipantMeta[] {
  return participants.filter((participant) => participant.leftAt == null);
}

export function replyEligibleMembers(
  participants: ConversationParticipantMeta[],
): ConversationParticipantMeta[] {
  return participants.filter(
    (participant) => participant.leftAt == null && participant.muted !== 1,
  );
}

export async function insertConversationParticipants(
  conversationId: string,
  personaIds: string[],
  opts: { group?: boolean } = {},
): Promise<void> {
  const ids = validateParticipantIds(
    personaIds,
    opts.group ?? idsAreGroup(personaIds),
  );
  const personas = await Promise.all(ids.map((id) => getPersonaAgent(id)));
  if (
    personas.some(
      (persona) => persona?.enabled !== 1 || persona.deletedAt != null,
    )
  ) {
    throw new Error("Every selected persona must be active");
  }
  const now = Date.now();
  await db.insert(conversationParticipant).values(
    personas.map((persona, position) => {
      const active = persona as PersonaAgentMeta;
      return {
        conversationId,
        personaAgentId: active.id,
        position,
        muted: 0,
        leftAt: null,
        snapshotJson: JSON.stringify(snapshotPersona(active)),
        memoryThroughMessageId: null,
        joinedAt: now,
      };
    }),
  );
  await Promise.all(ids.map((id) => touchPersonaAgent(id)));
}

function idsAreGroup(ids: string[]): boolean {
  return ids.length > 1;
}

export async function createPersonaConversation(opts: {
  personaIds: string[];
  title?: string;
  id?: string;
  group?: boolean;
}): Promise<string> {
  const group = opts.group ?? idsAreGroup(opts.personaIds);
  const ids = validateParticipantIds(opts.personaIds, group);
  const id = opts.id ?? crypto.randomUUID();
  const now = Date.now();
  await db.insert(conversation).values({
    id,
    title: opts.title?.trim() || DEFAULT_CONVERSATION_TITLE,
    createdAt: now,
    updatedAt: now,
    kind: "practice",
    learningAgentId: null,
  });
  try {
    await insertConversationParticipants(id, ids, { group });
  } catch (error) {
    await db.delete(conversation).where(eq(conversation.id, id));
    throw error;
  }
  return id;
}

export async function createGroupConversation(opts: {
  personaIds: string[];
  title?: string;
  id?: string;
}): Promise<string> {
  const ids = validateParticipantIds(opts.personaIds, true);
  const personas = await Promise.all(ids.map((id) => getPersonaAgent(id)));
  if (personas.some((persona) => !persona))
    throw new Error("Persona not found");
  const generatedTitle = personas
    .map((persona) => (persona as PersonaAgentMeta).name)
    .join(", ");
  return createPersonaConversation({
    personaIds: ids,
    title: opts.title?.trim() || generatedTitle,
    id: opts.id,
    group: true,
  });
}

export async function listConversationParticipants(
  conversationId: string,
): Promise<ConversationParticipantMeta[]> {
  return db
    .select()
    .from(conversationParticipant)
    .where(eq(conversationParticipant.conversationId, conversationId))
    .orderBy(asc(conversationParticipant.position));
}

export async function listResolvedConversationParticipants(
  conversationId: string,
): Promise<ResolvedConversationParticipant[]> {
  const participants = await listConversationParticipants(conversationId);
  return Promise.all(
    participants.map(async (participant) => {
      const live = await getPersonaAgent(participant.personaAgentId);
      const persona =
        live && live.deletedAt == null
          ? snapshotPersona(live)
          : parseParticipantSnapshot(
              participant.snapshotJson,
              participant.personaAgentId,
            );
      return { ...participant, persona, livePersona: live };
    }),
  );
}

export async function setParticipantMuted(
  conversationId: string,
  personaAgentId: string,
  muted: boolean,
): Promise<void> {
  const [participant] = await db
    .select()
    .from(conversationParticipant)
    .where(
      and(
        eq(conversationParticipant.conversationId, conversationId),
        eq(conversationParticipant.personaAgentId, personaAgentId),
      ),
    )
    .limit(1);
  if (!participant || participant.leftAt != null) {
    throw new Error("Conversation participant is unavailable");
  }
  await db
    .update(conversationParticipant)
    .set({ muted: muted ? 1 : 0 })
    .where(
      and(
        eq(conversationParticipant.conversationId, conversationId),
        eq(conversationParticipant.personaAgentId, personaAgentId),
      ),
    );
}

export async function leaveConversationParticipant(
  conversationId: string,
  personaAgentId: string,
): Promise<void> {
  const active = memoryEligibleMembers(
    await listConversationParticipants(conversationId),
  );
  const target = active.find(
    (participant) => participant.personaAgentId === personaAgentId,
  );
  if (!target) throw new Error("Conversation participant is unavailable");
  if (active.length === 1) {
    throw new Error("At least one persona must remain in the conversation");
  }
  await db
    .update(conversationParticipant)
    .set({ leftAt: Date.now(), muted: 1 })
    .where(
      and(
        eq(conversationParticipant.conversationId, conversationId),
        eq(conversationParticipant.personaAgentId, personaAgentId),
      ),
    );
}

export async function copyConversationParticipants(
  sourceConversationId: string,
  targetConversationId: string,
  opts: { includeInactive?: boolean } = {},
): Promise<void> {
  const all = await listConversationParticipants(sourceConversationId);
  const source = opts.includeInactive ? all : memoryEligibleMembers(all);
  if (source.length === 0) return;
  const now = Date.now();
  await db.insert(conversationParticipant).values(
    source.map((participant, position) => ({
      conversationId: targetConversationId,
      personaAgentId: participant.personaAgentId,
      position,
      muted: participant.muted,
      leftAt: opts.includeInactive ? participant.leftAt : null,
      snapshotJson: participant.snapshotJson,
      memoryThroughMessageId: null,
      joinedAt: now,
    })),
  );
}

export function buildExchangeMessages(opts: {
  conversationId: string;
  turnId: string;
  userText: string;
  displayText: string | null;
  primary: { personaId: string; text: string };
  secondary?: { personaId: string; text: string } | null;
  createdAt: number;
  excludeFromContext?: boolean;
}): PersonaChatMessage[] {
  const excluded = opts.excludeFromContext ? 1 : 0;
  const base = opts.createdAt * 10;
  const rows: PersonaChatMessage[] = [
    {
      id: crypto.randomUUID(),
      conversationId: opts.conversationId,
      turnId: opts.turnId,
      senderType: "user",
      personaAgentId: null,
      content: opts.userText,
      displayText: opts.displayText,
      excludeFromContext: excluded,
      createdAt: opts.createdAt,
      sortOrder: base,
    },
    {
      id: crypto.randomUUID(),
      conversationId: opts.conversationId,
      turnId: opts.turnId,
      senderType: "persona",
      personaAgentId: opts.primary.personaId,
      content: opts.primary.text,
      displayText: null,
      excludeFromContext: excluded,
      createdAt: opts.createdAt,
      sortOrder: base + 1,
    },
  ];
  if (opts.secondary?.text.trim()) {
    rows.push({
      id: crypto.randomUUID(),
      conversationId: opts.conversationId,
      turnId: opts.turnId,
      senderType: "persona",
      personaAgentId: opts.secondary.personaId,
      content: opts.secondary.text,
      displayText: null,
      excludeFromContext: excluded,
      createdAt: opts.createdAt,
      sortOrder: base + 2,
    });
  }
  return rows;
}

export async function persistPersonaExchange(opts: {
  conversationId: string;
  turnId: string;
  userText: string;
  displayText?: string;
  primary: { personaId: string; text: string };
  secondary?: { personaId: string; text: string } | null;
  excludeFromContext?: boolean;
  createdAt?: number;
}): Promise<string> {
  const createdAt = opts.createdAt ?? Date.now();
  await persistTurn(
    opts.conversationId,
    opts.userText,
    opts.primary.text,
    null,
    opts.turnId,
    {
      excludeFromContext: opts.excludeFromContext,
      displayText: opts.displayText,
      createdAt,
    },
  );
  try {
    await db.insert(chatMessage).values(
      buildExchangeMessages({
        conversationId: opts.conversationId,
        turnId: opts.turnId,
        userText: opts.userText,
        displayText: opts.displayText ?? null,
        primary: opts.primary,
        secondary: opts.secondary,
        createdAt,
        excludeFromContext: opts.excludeFromContext,
      }),
    );
  } catch (error) {
    await db.delete(turn).where(eq(turn.id, opts.turnId));
    throw error;
  }
  return opts.turnId;
}

export async function appendPersonaMessage(opts: {
  conversationId: string;
  turnId: string;
  personaId: string;
  text: string;
}): Promise<string> {
  const [last] = await db
    .select({
      sortOrder: chatMessage.sortOrder,
      createdAt: chatMessage.createdAt,
      excludeFromContext: chatMessage.excludeFromContext,
    })
    .from(chatMessage)
    .where(eq(chatMessage.turnId, opts.turnId))
    .orderBy(desc(chatMessage.sortOrder))
    .limit(1);
  if (!last) throw new Error("Persona exchange not found");
  const id = crypto.randomUUID();
  await db.insert(chatMessage).values({
    id,
    conversationId: opts.conversationId,
    turnId: opts.turnId,
    senderType: "persona",
    personaAgentId: opts.personaId,
    content: opts.text,
    displayText: null,
    excludeFromContext: last.excludeFromContext,
    createdAt: last.createdAt,
    sortOrder: last.sortOrder + 1,
  });
  return id;
}

export async function getPersonaExchangeIdentity(
  conversationId: string,
  turnId: string,
): Promise<{
  userText: string;
  displayText?: string;
  primaryPersonaId: string;
} | null> {
  const rows = await db
    .select()
    .from(chatMessage)
    .where(
      and(
        eq(chatMessage.conversationId, conversationId),
        eq(chatMessage.turnId, turnId),
      ),
    )
    .orderBy(asc(chatMessage.sortOrder), asc(chatMessage.id));
  const user = rows.find((row) => row.senderType === "user");
  const primary = rows.find(
    (row) => row.senderType === "persona" && row.personaAgentId != null,
  );
  if (!user || !primary?.personaAgentId) return null;
  return {
    userText: user.content,
    displayText: user.displayText ?? undefined,
    primaryPersonaId: primary.personaAgentId,
  };
}

export async function replacePersonaReplies(opts: {
  conversationId: string;
  turnId: string;
  primaryPersonaId: string;
  reply: string;
}): Promise<string> {
  const rows = await db
    .select()
    .from(chatMessage)
    .where(
      and(
        eq(chatMessage.conversationId, opts.conversationId),
        eq(chatMessage.turnId, opts.turnId),
      ),
    )
    .orderBy(asc(chatMessage.sortOrder));
  const user = rows.find((row) => row.senderType === "user");
  if (!user) throw new Error("Persona exchange not found");
  const id = crypto.randomUUID();
  await db
    .delete(chatMessage)
    .where(
      and(
        eq(chatMessage.conversationId, opts.conversationId),
        eq(chatMessage.turnId, opts.turnId),
        eq(chatMessage.senderType, "persona"),
      ),
    );
  await db.insert(chatMessage).values({
    id,
    conversationId: opts.conversationId,
    turnId: opts.turnId,
    senderType: "persona",
    personaAgentId: opts.primaryPersonaId,
    content: opts.reply,
    displayText: null,
    excludeFromContext: user.excludeFromContext,
    createdAt: user.createdAt,
    sortOrder: user.sortOrder + 1,
  });
  await updateTurnReply(opts.turnId, opts.reply);
  return id;
}

export async function loadPersonaExchanges(
  conversationId: string,
  limit = 200,
): Promise<PersonaExchange[]> {
  const messages = await db
    .select()
    .from(chatMessage)
    .where(eq(chatMessage.conversationId, conversationId))
    .orderBy(asc(chatMessage.sortOrder), asc(chatMessage.id));
  if (messages.length === 0) return [];
  const turnIds = [
    ...new Set(messages.flatMap((message) => message.turnId ?? [])),
  ];
  const turnRows =
    turnIds.length > 0
      ? await db.select().from(turn).where(inArray(turn.id, turnIds))
      : [];
  const turnsById = new Map(turnRows.map((row) => [row.id, row]));
  const messagesByTurn = new Map<string, PersonaChatMessage[]>();
  for (const message of messages) {
    if (!message.turnId) continue;
    const current = messagesByTurn.get(message.turnId) ?? [];
    current.push(message);
    messagesByTurn.set(message.turnId, current);
  }
  return [...messagesByTurn.entries()].slice(-limit).map(([turnId, rows]) => {
    const storedTurn = turnsById.get(turnId);
    const feedback = parseTurnFeedback(storedTurn?.analysisJson ?? null);
    const user = rows.find((row) => row.senderType === "user");
    return {
      id: turnId,
      createdAt: storedTurn?.createdAt ?? rows[0]?.createdAt ?? 0,
      userText: user?.content ?? storedTurn?.userInput ?? "",
      displayText: user?.displayText ?? storedTurn?.displayText ?? undefined,
      personaMessages: rows
        .filter(
          (row): row is PersonaChatMessage & { personaAgentId: string } =>
            row.senderType === "persona" && !!row.personaAgentId,
        )
        .map((row) => ({
          id: row.id,
          personaAgentId: row.personaAgentId,
          text: row.content,
          createdAt: row.createdAt,
          sortOrder: row.sortOrder,
        })),
      analysis: feedback.analysis,
      analysisProse: feedback.prose,
      analysisDiagnostic: feedback.diagnostic,
      excludeFromContext:
        (user?.excludeFromContext ?? storedTurn?.excludeFromContext ?? 0) === 1,
      copiedFromTurnId: storedTurn?.copiedFromTurnId ?? undefined,
    };
  });
}

export async function getPersonaMessagesForConversation(
  conversationId: string,
  opts: { includeExcluded?: boolean } = {},
): Promise<PersonaChatMessage[]> {
  const where = opts.includeExcluded
    ? eq(chatMessage.conversationId, conversationId)
    : and(
        eq(chatMessage.conversationId, conversationId),
        eq(chatMessage.excludeFromContext, 0),
      );
  return db
    .select()
    .from(chatMessage)
    .where(where)
    .orderBy(asc(chatMessage.sortOrder), asc(chatMessage.id));
}

export async function getPersonaMessagesAfterTurn(
  conversationId: string,
  afterTurnId: string | null,
): Promise<PersonaChatMessage[]> {
  if (!afterTurnId) return getPersonaMessagesForConversation(conversationId);
  const [mark] = await db
    .select({ id: chatMessage.id, sortOrder: chatMessage.sortOrder })
    .from(chatMessage)
    .where(
      and(
        eq(chatMessage.conversationId, conversationId),
        eq(chatMessage.turnId, afterTurnId),
      ),
    )
    .orderBy(desc(chatMessage.sortOrder), desc(chatMessage.id))
    .limit(1);
  if (!mark) return getPersonaMessagesForConversation(conversationId);
  return db
    .select()
    .from(chatMessage)
    .where(
      and(
        eq(chatMessage.conversationId, conversationId),
        eq(chatMessage.excludeFromContext, 0),
        or(
          gt(chatMessage.sortOrder, mark.sortOrder),
          and(
            eq(chatMessage.sortOrder, mark.sortOrder),
            gt(chatMessage.id, mark.id),
          ),
        ),
      ),
    )
    .orderBy(asc(chatMessage.sortOrder), asc(chatMessage.id));
}

export async function deletePersonaMessagesForTurns(
  turnIds: string[],
): Promise<void> {
  for (let index = 0; index < turnIds.length; index += 200) {
    const chunk = turnIds.slice(index, index + 200);
    await db.delete(chatMessage).where(inArray(chatMessage.turnId, chunk));
  }
}

export async function updateParticipantMemoryWatermark(
  conversationId: string,
  personaAgentId: string,
  messageId: string,
): Promise<void> {
  await db
    .update(conversationParticipant)
    .set({ memoryThroughMessageId: messageId })
    .where(
      and(
        eq(conversationParticipant.conversationId, conversationId),
        eq(conversationParticipant.personaAgentId, personaAgentId),
        isNull(conversationParticipant.leftAt),
      ),
    );
}

export function namedPersonaTranscript(
  messages: PersonaChatMessage[],
  names: Record<string, string>,
  opts: { forContext?: boolean } = {},
): string {
  return messages
    .flatMap((message) => {
      const text =
        message.senderType === "user" && !opts.forContext
          ? message.displayText || message.content
          : message.content;
      if (!text.trim()) return [];
      const speaker =
        message.senderType === "user"
          ? "User"
          : names[message.personaAgentId ?? ""] || "Persona";
      return `${speaker}: ${text.trim()}`;
    })
    .join("\n");
}

function conversationHasDrill(modifiersJson: string | null): boolean {
  if (!modifiersJson) return false;
  try {
    const value = JSON.parse(modifiersJson) as Record<string, unknown>;
    return Boolean(
      value.drill || value.quickfire || value.dictation || value.reviewDrill,
    );
  } catch {
    return false;
  }
}

// Backup v1 has no persona tables, and migrations have already run by restore
// time. Recreate the same Maya bindings/messages that migration 51 creates.
export async function backfillLegacyPersonaChat(): Promise<void> {
  const conversations = await db.select().from(conversation);
  const existingParticipants = await db
    .select({ conversationId: conversationParticipant.conversationId })
    .from(conversationParticipant);
  const bound = new Set(
    existingParticipants.map((participant) => participant.conversationId),
  );
  for (const row of conversations) {
    if (
      row.kind !== "practice" ||
      conversationHasDrill(row.agentModifiersJson) ||
      bound.has(row.id)
    ) {
      continue;
    }
    await insertConversationParticipants(row.id, ["maya"], { group: false });
  }

  const boundAfter = new Set(
    (
      await db
        .select({ conversationId: conversationParticipant.conversationId })
        .from(conversationParticipant)
    ).map((participant) => participant.conversationId),
  );
  const legacyTurns = await db.select().from(turn);
  for (const storedTurn of legacyTurns) {
    if (
      !storedTurn.conversationId ||
      !boundAfter.has(storedTurn.conversationId)
    ) {
      continue;
    }
    await db
      .insert(chatMessage)
      .values([
        {
          id: `legacy-user-${storedTurn.id}`,
          conversationId: storedTurn.conversationId,
          turnId: storedTurn.id,
          senderType: "user",
          personaAgentId: null,
          content: storedTurn.userInput,
          displayText: storedTurn.displayText,
          excludeFromContext: storedTurn.excludeFromContext,
          createdAt: storedTurn.createdAt,
          sortOrder: storedTurn.createdAt * 10,
        },
        {
          id: `legacy-persona-${storedTurn.id}`,
          conversationId: storedTurn.conversationId,
          turnId: storedTurn.id,
          senderType: "persona",
          personaAgentId: "maya",
          content: storedTurn.reply,
          displayText: null,
          excludeFromContext: storedTurn.excludeFromContext,
          createdAt: storedTurn.createdAt,
          sortOrder: storedTurn.createdAt * 10 + 1,
        },
      ])
      .onConflictDoNothing();
  }
}

/** Backfill turn rows adopted after migrations (the pre-conversation legacy path). */
export async function backfillPersonaMessagesForConversation(
  conversationId: string,
  personaId = "maya",
): Promise<void> {
  const storedTurns = await db
    .select()
    .from(turn)
    .where(eq(turn.conversationId, conversationId));
  for (const storedTurn of storedTurns) {
    await db
      .insert(chatMessage)
      .values([
        {
          id: `legacy-user-${storedTurn.id}`,
          conversationId,
          turnId: storedTurn.id,
          senderType: "user",
          personaAgentId: null,
          content: storedTurn.userInput,
          displayText: storedTurn.displayText,
          excludeFromContext: storedTurn.excludeFromContext,
          createdAt: storedTurn.createdAt,
          sortOrder: storedTurn.createdAt * 10,
        },
        {
          id: `legacy-persona-${storedTurn.id}`,
          conversationId,
          turnId: storedTurn.id,
          senderType: "persona",
          personaAgentId: personaId,
          content: storedTurn.reply,
          displayText: null,
          excludeFromContext: storedTurn.excludeFromContext,
          createdAt: storedTurn.createdAt,
          sortOrder: storedTurn.createdAt * 10 + 1,
        },
      ])
      .onConflictDoNothing();
  }
}
