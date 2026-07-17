import type { PersonaExchange } from "../db/persona-chat";
import type { ChatTurn } from "../db/turns";

interface PersonaPickerSummary {
  id: string;
  name: string;
  icon: string;
  lastUsedAt?: number | null;
}

export function compactPersonaSelection(
  personas: PersonaPickerSummary[],
  groupTitle: string,
): { icons: string[]; label: string; group: boolean } {
  const group = personas.length > 1;
  return {
    icons: personas.map((persona) => persona.icon),
    label:
      (group ? groupTitle.trim() : "") ||
      personas.map((persona) => persona.name).join(", "),
    group,
  };
}

export function personaPickerSections<T extends PersonaPickerSummary>(
  personas: T[],
  recentLimit = 3,
): { recent: T[]; remaining: T[] } {
  const recent = [...personas]
    .filter((persona) => persona.lastUsedAt != null)
    .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))
    .slice(0, recentLimit);
  const recentIds = new Set(recent.map((persona) => persona.id));
  return {
    recent,
    remaining: personas.filter((persona) => !recentIds.has(persona.id)),
  };
}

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
    copiedFromTurnId: exchange.copiedFromTurnId,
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

interface MentionMember {
  id: string;
  name: string;
  muted?: number;
  leftAt?: number | null;
}

function mentionToken(
  input: string,
  cursor: number,
): { start: number; query: string } | null {
  const at = Math.max(0, Math.min(input.length, cursor));
  const before = input.slice(0, at);
  const match = before.match(/(?:^|\s)@([^@\s]*)$/u);
  if (!match) return null;
  const marker = before.lastIndexOf("@", at - 1);
  return marker < 0 ? null : { start: marker, query: match[1] };
}

export function mentionSuggestions<T extends MentionMember>(
  input: string,
  cursor: number,
  members: T[],
): T[] {
  const token = mentionToken(input, cursor);
  if (!token) return [];
  const query = token.query.toLocaleLowerCase();
  return members.filter(
    (member) =>
      member.muted !== 1 &&
      member.leftAt == null &&
      member.name.toLocaleLowerCase().startsWith(query),
  );
}

export function completePersonaMention(
  input: string,
  name: string,
  cursor: number,
): { value: string; cursor: number } {
  const at = Math.max(0, Math.min(input.length, cursor));
  const token = mentionToken(input, at);
  if (!token) return insertPersonaMention(input, name, at);
  const replacement = `@${name} `;
  return {
    value: input.slice(0, token.start) + replacement + input.slice(at),
    cursor: token.start + replacement.length,
  };
}
