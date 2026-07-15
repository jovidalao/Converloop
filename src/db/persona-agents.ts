import { asc, eq, isNull } from "drizzle-orm";
import { deletePersonaMemory } from "../persona/memory";
import { getAppState, setAppState } from "./app-state";
import { db } from "./client";
import { type PersonaAgent, personaAgent } from "./schema";

export const BUILTIN_PERSONA_IDS = ["maya", "alex", "lina"] as const;
export const DEFAULT_PERSONA_ID = "maya";
export const DEFAULT_PERSONA_STATE_KEY = "persona.defaultAgentId";

export const PERSONA_REGISTER_VALUES = ["casual", "neutral", "formal"] as const;
export type PersonaRegister = (typeof PERSONA_REGISTER_VALUES)[number];

export const PERSONA_PACE_VALUES = ["relaxed", "balanced", "brisk"] as const;
export type PersonaConversationPace = (typeof PERSONA_PACE_VALUES)[number];

export interface PersonaAgentDraft {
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

export type PersonaAgentMeta = PersonaAgent;

interface BuiltInPersona extends PersonaAgentDraft {
  id: (typeof BUILTIN_PERSONA_IDS)[number];
}

export const DEFAULT_PERSONAS: readonly BuiltInPersona[] = [
  {
    id: "maya",
    name: "Maya",
    icon: "🌿",
    description: "Warm and natural; keeps everyday conversations flowing.",
    prompt:
      "Be a warm, attentive conversation partner who remembers ongoing threads and makes the learner feel at ease.",
    accent: "American English",
    register: "casual",
    conversationPace: "balanced",
    edgeVoice: "en-US-EmmaMultilingualNeural",
    mimoVoice: "Chloe",
    speechRate: 0,
  },
  {
    id: "alex",
    name: "Alex",
    icon: "⚡",
    description:
      "Curious and direct; enjoys follow-up questions and friendly debate.",
    prompt:
      "Be curious, energetic, and willing to challenge ideas kindly. Ask precise follow-up questions and invite friendly disagreement.",
    accent: "British English",
    register: "casual",
    conversationPace: "brisk",
    edgeVoice: "en-GB-RyanNeural",
    mimoVoice: "Milo",
    speechRate: 8,
  },
  {
    id: "lina",
    name: "Lina",
    icon: "🌙",
    description:
      "Patient and thoughtful; guides expression and cultural exchange.",
    prompt:
      "Be patient, calm, and gently guiding. Help the learner express nuanced ideas through natural cultural conversation.",
    accent: "Australian English",
    register: "neutral",
    conversationPace: "relaxed",
    edgeVoice: "en-AU-NatashaNeural",
    mimoVoice: "Mia",
    speechRate: -8,
  },
];

function nonempty(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`Persona ${label} is required`);
  return trimmed;
}

function nullableText(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed || null;
}

export function normalizePersonaDraft(
  draft: PersonaAgentDraft,
): PersonaAgentDraft {
  const register = PERSONA_REGISTER_VALUES.includes(draft.register)
    ? draft.register
    : "casual";
  const conversationPace = PERSONA_PACE_VALUES.includes(draft.conversationPace)
    ? draft.conversationPace
    : "balanced";
  const numericRate = Number.isFinite(draft.speechRate) ? draft.speechRate : 0;
  return {
    name: nonempty(draft.name, "name"),
    icon: nonempty(draft.icon, "icon"),
    description: nonempty(draft.description, "description"),
    prompt: nonempty(draft.prompt, "prompt"),
    accent: draft.accent.trim(),
    register,
    conversationPace,
    edgeVoice: nullableText(draft.edgeVoice),
    mimoVoice: nullableText(draft.mimoVoice),
    speechRate: Math.round(Math.min(100, Math.max(-50, numericRate))),
  };
}

export function canDisablePersona(
  persona: Pick<PersonaAgentMeta, "id">,
  defaultId: string,
): boolean {
  return persona.id !== defaultId;
}

export function canDeletePersona(
  persona: Pick<PersonaAgentMeta, "id" | "builtIn">,
  defaultId: string,
): boolean {
  return persona.id !== defaultId && persona.builtIn !== 1;
}

export async function ensureBuiltInPersonaAgents(): Promise<void> {
  const now = Date.now();
  const rows = await db.select({ id: personaAgent.id }).from(personaAgent);
  const existing = new Set(rows.map((row) => row.id));
  const missing = DEFAULT_PERSONAS.filter((seed) => !existing.has(seed.id));
  if (missing.length > 0) {
    await db.insert(personaAgent).values(
      missing.map((seed) => ({
        ...seed,
        enabled: 1,
        builtIn: 1,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        lastUsedAt: null,
      })),
    );
  }
  await resolveDefaultPersonaAgent();
}

export async function listPersonaAgents(
  opts: { includeDisabled?: boolean; includeDeleted?: boolean } = {},
): Promise<PersonaAgentMeta[]> {
  const rows = await db
    .select()
    .from(personaAgent)
    .orderBy(asc(personaAgent.builtIn), asc(personaAgent.createdAt));
  return rows.filter(
    (row) =>
      (opts.includeDeleted || row.deletedAt == null) &&
      (opts.includeDisabled || row.enabled === 1),
  );
}

export async function getPersonaAgent(
  id: string,
): Promise<PersonaAgentMeta | null> {
  const [row] = await db
    .select()
    .from(personaAgent)
    .where(eq(personaAgent.id, id))
    .limit(1);
  return row ?? null;
}

export async function createPersonaAgent(
  draft: PersonaAgentDraft,
  id = crypto.randomUUID(),
): Promise<string> {
  const normalized = normalizePersonaDraft(draft);
  const now = Date.now();
  await db.insert(personaAgent).values({
    id,
    ...normalized,
    enabled: 1,
    builtIn: 0,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    lastUsedAt: null,
  });
  return id;
}

export async function duplicatePersonaAgent(id: string): Promise<string> {
  const source = await getPersonaAgent(id);
  if (!source || source.deletedAt != null) throw new Error("Persona not found");
  return createPersonaAgent({
    name: `${source.name} copy`,
    icon: source.icon,
    description: source.description,
    prompt: source.prompt,
    accent: source.accent,
    register: source.register,
    conversationPace: source.conversationPace,
    edgeVoice: source.edgeVoice,
    mimoVoice: source.mimoVoice,
    speechRate: source.speechRate,
  });
}

export async function updatePersonaAgent(
  id: string,
  patch: Partial<PersonaAgentDraft>,
): Promise<void> {
  const current = await getPersonaAgent(id);
  if (!current || current.deletedAt != null)
    throw new Error("Persona not found");
  const next = normalizePersonaDraft({
    name: patch.name ?? current.name,
    icon: patch.icon ?? current.icon,
    description: patch.description ?? current.description,
    prompt: patch.prompt ?? current.prompt,
    accent: patch.accent ?? current.accent,
    register: patch.register ?? current.register,
    conversationPace: patch.conversationPace ?? current.conversationPace,
    edgeVoice:
      patch.edgeVoice === undefined ? current.edgeVoice : patch.edgeVoice,
    mimoVoice:
      patch.mimoVoice === undefined ? current.mimoVoice : patch.mimoVoice,
    speechRate: patch.speechRate ?? current.speechRate,
  });
  await db
    .update(personaAgent)
    .set({ ...next, updatedAt: Date.now() })
    .where(eq(personaAgent.id, id));
}

export async function getDefaultPersonaAgentId(): Promise<string> {
  return (await getAppState(DEFAULT_PERSONA_STATE_KEY)) ?? DEFAULT_PERSONA_ID;
}

export async function setDefaultPersonaAgentId(id: string): Promise<void> {
  const persona = await getPersonaAgent(id);
  if (persona?.enabled !== 1 || persona.deletedAt != null) {
    throw new Error("Default persona must be active");
  }
  await setAppState(DEFAULT_PERSONA_STATE_KEY, id);
}

export async function resolveDefaultPersonaAgent(): Promise<PersonaAgentMeta> {
  const stored = await getDefaultPersonaAgentId();
  const candidate = await getPersonaAgent(stored);
  if (candidate && candidate.enabled === 1 && candidate.deletedAt == null) {
    return candidate;
  }
  const maya = await getPersonaAgent(DEFAULT_PERSONA_ID);
  if (!maya) throw new Error("Built-in default persona is missing");
  if (maya.enabled !== 1 || maya.deletedAt != null) {
    await db
      .update(personaAgent)
      .set({ enabled: 1, deletedAt: null, updatedAt: Date.now() })
      .where(eq(personaAgent.id, DEFAULT_PERSONA_ID));
  }
  await setAppState(DEFAULT_PERSONA_STATE_KEY, DEFAULT_PERSONA_ID);
  return { ...maya, enabled: 1, deletedAt: null };
}

export async function setPersonaAgentEnabled(
  id: string,
  enabled: boolean,
): Promise<void> {
  const persona = await getPersonaAgent(id);
  if (!persona || persona.deletedAt != null)
    throw new Error("Persona not found");
  const defaultId = await getDefaultPersonaAgentId();
  if (!enabled && !canDisablePersona(persona, defaultId)) {
    throw new Error("Set another default persona before disabling this one");
  }
  await db
    .update(personaAgent)
    .set({ enabled: enabled ? 1 : 0, updatedAt: Date.now() })
    .where(eq(personaAgent.id, id));
}

export async function deletePersonaAgent(id: string): Promise<void> {
  const persona = await getPersonaAgent(id);
  if (!persona || persona.deletedAt != null)
    throw new Error("Persona not found");
  const defaultId = await getDefaultPersonaAgentId();
  if (!canDeletePersona(persona, defaultId)) {
    throw new Error(
      persona.builtIn === 1
        ? "Built-in personas cannot be deleted"
        : "Set another default persona before deleting this one",
    );
  }
  const now = Date.now();
  await db
    .update(personaAgent)
    .set({ enabled: 0, deletedAt: now, updatedAt: now })
    .where(eq(personaAgent.id, id));
  await deletePersonaMemory(id);
}

export async function touchPersonaAgent(id: string): Promise<void> {
  await db
    .update(personaAgent)
    .set({ lastUsedAt: Date.now() })
    .where(eq(personaAgent.id, id));
}

export async function listRecentlyUsedPersonaAgents(
  limit = 3,
): Promise<PersonaAgentMeta[]> {
  const rows = await listPersonaAgents();
  return rows
    .filter((row) => row.lastUsedAt != null)
    .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))
    .slice(0, limit);
}

export async function countActivePersonaAgents(): Promise<number> {
  const rows = await db
    .select({ id: personaAgent.id })
    .from(personaAgent)
    .where(isNull(personaAgent.deletedAt));
  return rows.length;
}
