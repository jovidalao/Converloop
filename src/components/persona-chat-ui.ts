import type { PersonaExchange } from "../db/persona-chat";
import type { ChatTurn } from "../db/turns";

export function personaExchangesToChatTurns(
  exchanges: PersonaExchange[],
  fallbackTurns: ChatTurn[] = [],
): ChatTurn[] {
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
  if (fallbackTurns.length === 0) return converted;
  const byId = new Map(converted.map((turn) => [turn.id, turn]));
  const merged = fallbackTurns.map((turn) => byId.get(turn.id) ?? turn);
  const fallbackIds = new Set(fallbackTurns.map((turn) => turn.id));
  return [...merged, ...converted.filter((turn) => !fallbackIds.has(turn.id))];
}

export function toggleGroupPersonaSelection(
  selected: string[],
  personaId: string,
): string[] {
  if (selected.includes(personaId)) {
    return selected.filter((id) => id !== personaId);
  }
  return selected.length >= 4 ? selected : [...selected, personaId];
}

export function insertPersonaMention(
  input: string,
  name: string,
  cursor: number,
): { value: string; cursor: number } {
  const at = Math.max(0, Math.min(input.length, cursor));
  const before = input.slice(0, at);
  const after = input.slice(at);
  const leading = before && !/\s$/.test(before) ? " " : "";
  const trailing = after && !/^\s/.test(after) ? " " : "";
  const mention = `${leading}@${name}${trailing || " "}`;
  return {
    value: before + mention + after,
    cursor: before.length + mention.length,
  };
}
