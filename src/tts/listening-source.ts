import type { ConversationMeta } from "../db/conversations";
import {
  listResolvedConversationParticipants,
  loadPersonaExchanges,
} from "../db/persona-chat";
import { type ChatTurn, loadChatHistory } from "../db/turns";
import { buildConversationItems, type ListeningItem } from "./listening";

function mergePersonaHistory(
  fallback: ChatTurn[],
  exchanges: Awaited<ReturnType<typeof loadPersonaExchanges>>,
): ChatTurn[] {
  if (exchanges.length === 0) return fallback;
  const converted = exchanges.map((exchange) => ({
    id: exchange.id,
    userText: exchange.userText,
    displayText: exchange.displayText,
    partnerText: exchange.personaMessages[0]?.text,
    personaMessages: exchange.personaMessages.map((message) => ({
      id: message.id,
      personaAgentId: message.personaAgentId,
      text: message.text,
    })),
    analysis: exchange.analysis,
    analysisProse: exchange.analysisProse,
    analysisDiagnostic: exchange.analysisDiagnostic,
    excludeFromContext: exchange.excludeFromContext,
  }));
  const convertedById = new Map(converted.map((turn) => [turn.id, turn]));
  const fallbackIds = new Set(fallback.map((turn) => turn.id));
  return [
    ...fallback.map((turn) => convertedById.get(turn.id) ?? turn),
    ...converted.filter((turn) => !fallbackIds.has(turn.id)),
  ];
}

export async function loadConversationListeningItems(
  conversation: ConversationMeta,
  limit = 500,
): Promise<ListeningItem[]> {
  const [fallback, exchanges, participants] = await Promise.all([
    loadChatHistory(conversation.id, limit),
    loadPersonaExchanges(conversation.id, limit),
    listResolvedConversationParticipants(conversation.id),
  ]);
  const personas = Object.fromEntries(
    participants.map((participant) => [
      participant.personaAgentId,
      participant.persona,
    ]),
  );
  return buildConversationItems(
    conversation,
    mergePersonaHistory(fallback, exchanges),
    personas,
  );
}
