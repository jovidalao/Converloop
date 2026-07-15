import { runPersonaMemoryMaintainer } from "../agents/persona-memory";
import { getProvider, loadConfig } from "../config";
import {
  type ConversationParticipantMeta,
  getPersonaMessagesForConversation,
  listResolvedConversationParticipants,
  memoryEligibleMembers,
  namedPersonaTranscript,
  updateParticipantMemoryWatermark,
} from "../db/persona-chat";
import {
  readPersonaMemory,
  validatePersonaMemoryUpdate,
  writePersonaMemory,
} from "./memory";

const EVERY_N_USER_MESSAGES = 6;
const IDLE_DELAY_MS = 10 * 60 * 1_000;
const TRANSCRIPT_CHAR_BUDGET = 6_000;

export function personaIdsForMemoryBatch(
  participants: ConversationParticipantMeta[],
): string[] {
  return memoryEligibleMembers(participants).map(
    (participant) => participant.personaAgentId,
  );
}

export interface PersonaMemoryBatchItem {
  personaId: string;
  currentMd: string;
  proposedMd: string;
  throughMessageId: string;
}

export async function applyPersonaMemoryBatch(
  items: PersonaMemoryBatchItem[],
  deps: {
    write: (personaId: string, content: string) => Promise<void>;
    updateWatermark: (personaId: string, messageId: string) => Promise<void>;
  },
): Promise<void> {
  for (const item of items) {
    const validated = validatePersonaMemoryUpdate(
      item.currentMd,
      item.proposedMd,
    );
    await deps.write(item.personaId, validated);
    await deps.updateWatermark(item.personaId, item.throughMessageId);
  }
}

const dirtyCounts = new Map<string, number>();
const running = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function clearTimer(conversationId: string): void {
  const timer = timers.get(conversationId);
  if (timer) clearTimeout(timer);
  timers.delete(conversationId);
}

async function runJob(conversationId: string): Promise<boolean> {
  const provider = await getProvider();
  if (!provider) return false;
  const participants = (
    await listResolvedConversationParticipants(conversationId)
  ).filter(
    (participant) =>
      participant.leftAt == null && participant.livePersona?.deletedAt == null,
  );
  if (participants.length === 0) return true;
  const messages = await getPersonaMessagesForConversation(conversationId);
  if (messages.length === 0) return true;

  const startIndexes = participants.map((participant) => {
    if (!participant.memoryThroughMessageId) return 0;
    const index = messages.findIndex(
      (message) => message.id === participant.memoryThroughMessageId,
    );
    return index < 0 ? 0 : index + 1;
  });
  const start = Math.min(...startIndexes);
  const unseen = messages.slice(start);
  if (unseen.length === 0) return true;
  const lastMessage = unseen[unseen.length - 1];
  const names = Object.fromEntries(
    participants.map((participant) => [
      participant.personaAgentId,
      participant.persona.name,
    ]),
  );
  const transcript = namedPersonaTranscript(unseen, names).slice(
    -TRANSCRIPT_CHAR_BUDGET,
  );
  const personas = await Promise.all(
    participants.map(async (participant) => ({
      id: participant.personaAgentId,
      name: participant.persona.name,
      currentMd: await readPersonaMemory(participant.personaAgentId),
    })),
  );
  const config = loadConfig();
  const updates = await runPersonaMemoryMaintainer(provider, {
    nativeLanguage: config.nativeLanguage,
    targetLanguage: config.targetLanguage,
    transcript,
    personas,
  });
  const currentById = new Map(
    personas.map((persona) => [persona.id, persona.currentMd]),
  );
  await applyPersonaMemoryBatch(
    updates.map((update) => ({
      personaId: update.personaId,
      currentMd: currentById.get(update.personaId) ?? "",
      proposedMd: update.memoryMd,
      throughMessageId: lastMessage.id,
    })),
    {
      write: writePersonaMemory,
      updateWatermark: (personaId, messageId) =>
        updateParticipantMemoryWatermark(conversationId, personaId, messageId),
    },
  );
  return true;
}

export async function runPersonaMemoryNow(
  conversationId: string,
): Promise<boolean> {
  if (running.has(conversationId)) return false;
  running.add(conversationId);
  clearTimer(conversationId);
  try {
    const written = await runJob(conversationId);
    if (written) dirtyCounts.delete(conversationId);
    return written;
  } finally {
    running.delete(conversationId);
  }
}

export function markPersonaMemoryDirty(conversationId: string): void {
  const count = (dirtyCounts.get(conversationId) ?? 0) + 1;
  dirtyCounts.set(conversationId, count);
  clearTimer(conversationId);
  if (count >= EVERY_N_USER_MESSAGES) {
    void runPersonaMemoryNow(conversationId).catch(() => {});
    return;
  }
  timers.set(
    conversationId,
    setTimeout(() => {
      timers.delete(conversationId);
      void runPersonaMemoryNow(conversationId).catch(() => {});
    }, IDLE_DELAY_MS),
  );
}

export function flushPersonaMemoriesSoon(conversationId?: string): void {
  const ids = conversationId ? [conversationId] : [...dirtyCounts.keys()];
  for (const id of ids) {
    if (dirtyCounts.has(id)) void runPersonaMemoryNow(id).catch(() => {});
  }
}
