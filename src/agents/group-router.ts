import { z } from "zod";
import type { ModelProvider } from "../providers/types";
import { toJsonSchema } from "./json-schema";
import { parseLLMJson } from "./parse-llm-json";

const ROUTER_TRANSCRIPT_CHARS = 4_000;
const ROUTER_INPUT_CHARS = 1_000;

const GroupRouteSchema = z.object({
  primaryId: z.string().min(1),
  secondaryId: z.string().nullable(),
});

export interface GroupRouteMember {
  id: string;
  name: string;
  description: string;
  eligible: boolean;
  lastSpokeAt: number | null;
}

export interface PersonaTurnRoute {
  primaryId: string;
  secondaryId: string | null;
  learnerInput: string;
  source: "single" | "mention" | "model" | "fallback";
}

export class UnavailablePersonaMentionError extends Error {
  readonly personaId: string;

  constructor(persona: Pick<GroupRouteMember, "id" | "name">) {
    super(`${persona.name} is not available to reply in this conversation`);
    this.name = "UnavailablePersonaMentionError";
    this.personaId = persona.id;
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentionedMembers(
  input: string,
  members: GroupRouteMember[],
): GroupRouteMember[] {
  const matches = members.flatMap((member) => {
    const pattern = new RegExp(`@${escapeRegex(member.name)}\\b`, "gi");
    const found = [...input.matchAll(pattern)];
    return found.map((match) => ({ member, index: match.index ?? 0 }));
  });
  matches.sort((a, b) => a.index - b.index);
  const seen = new Set<string>();
  return matches.flatMap(({ member }) => {
    if (seen.has(member.id)) return [];
    seen.add(member.id);
    return [member];
  });
}

export function stripPersonaMentions(
  input: string,
  members: Pick<GroupRouteMember, "name">[],
): string {
  let stripped = input;
  for (const member of [...members].sort(
    (a, b) => b.name.length - a.name.length,
  )) {
    stripped = stripped.replace(
      new RegExp(`@${escapeRegex(member.name)}\\b\\s*[,，:]?\\s*`, "gi"),
      "",
    );
  }
  return stripped
    .replace(/[ \t]+/g, " ")
    .replace(/\s+([,.!?;:，。！？；：])/g, "$1")
    .trim();
}

function leastRecent(members: GroupRouteMember[]): GroupRouteMember {
  return [...members].sort((a, b) => {
    if (a.lastSpokeAt == null && b.lastSpokeAt != null) return -1;
    if (a.lastSpokeAt != null && b.lastSpokeAt == null) return 1;
    return (a.lastSpokeAt ?? 0) - (b.lastSpokeAt ?? 0);
  })[0];
}

function compactTail(value: string, max: number): string {
  return value.length <= max ? value : value.slice(-max);
}

export async function routePersonaTurn(
  provider: ModelProvider,
  input: {
    userInput: string;
    members: GroupRouteMember[];
    recentTranscript: string;
  },
): Promise<PersonaTurnRoute> {
  const eligible = input.members.filter((member) => member.eligible);
  if (eligible.length === 0) {
    throw new Error("No persona is available to reply");
  }

  const mentions = mentionedMembers(input.userInput, input.members);
  const unavailable = mentions.find((member) => !member.eligible);
  if (unavailable) throw new UnavailablePersonaMentionError(unavailable);
  const learnerInput = stripPersonaMentions(input.userInput, input.members);

  if (mentions.length > 0) {
    return {
      primaryId: mentions[0].id,
      secondaryId: mentions[1]?.id ?? null,
      learnerInput,
      source: "mention",
    };
  }

  if (eligible.length === 1) {
    return {
      primaryId: eligible[0].id,
      secondaryId: null,
      learnerInput: input.userInput,
      source: "single",
    };
  }

  const memberList = eligible
    .map(
      (member) =>
        `- ${member.id}: ${member.name} — ${member.description} (last spoke: ${member.lastSpokeAt ?? "never"})`,
    )
    .join("\n");
  try {
    const raw = await provider.generate({
      messages: [
        {
          role: "system",
          content: `Choose who should answer next in a language-learning group chat. Pick exactly one primary speaker. Choose a secondary only when a distinct brief addition, friendly disagreement, or complementary perspective would materially improve the exchange; otherwise use null. Return only the requested JSON.`,
        },
        {
          role: "user",
          content: `AVAILABLE PERSONAS\n${memberList}\n\nRECENT CHAT\n${compactTail(input.recentTranscript, ROUTER_TRANSCRIPT_CHARS) || "(none)"}\n\nLATEST LEARNER MESSAGE\n${compactTail(input.userInput, ROUTER_INPUT_CHARS)}`,
        },
      ],
      temperature: 0.1,
      maxTokens: 200,
      jsonSchema: toJsonSchema("GroupSpeakerRoute", GroupRouteSchema),
      meta: { label: "group-router" },
    });
    const json = parseLLMJson(raw);
    if (!json.ok) throw new Error(json.error);
    const route = GroupRouteSchema.parse(json.value);
    const ids = new Set(eligible.map((member) => member.id));
    if (!ids.has(route.primaryId)) throw new Error("Invalid primary persona");
    if (
      route.secondaryId != null &&
      (!ids.has(route.secondaryId) || route.secondaryId === route.primaryId)
    ) {
      throw new Error("Invalid secondary persona");
    }
    return {
      primaryId: route.primaryId,
      secondaryId: route.secondaryId,
      learnerInput: input.userInput,
      source: "model",
    };
  } catch {
    return {
      primaryId: leastRecent(eligible).id,
      secondaryId: null,
      learnerInput: input.userInput,
      source: "fallback",
    };
  }
}
