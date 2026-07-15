import { z } from "zod";
import type { ChatMessage, ModelProvider } from "../providers/types";
import { toJsonSchema } from "./json-schema";
import { parseLLMJson } from "./parse-llm-json";

const PersonaMemoryBatchSchema = z.object({
  updates: z.array(
    z.object({
      personaId: z.string().min(1),
      memoryMd: z.string().max(8_000),
    }),
  ),
});

export interface PersonaMemoryMaintainerInput {
  nativeLanguage: string;
  targetLanguage: string;
  transcript: string;
  personas: {
    id: string;
    name: string;
    currentMd: string;
  }[];
}

export interface PersonaMemoryMaintainerUpdate {
  personaId: string;
  memoryMd: string;
}

export async function runPersonaMemoryMaintainer(
  provider: ModelProvider,
  input: PersonaMemoryMaintainerInput,
): Promise<PersonaMemoryMaintainerUpdate[]> {
  const requestedIds = new Set(input.personas.map((persona) => persona.id));
  const system = `You maintain concise, separate relationship-memory Markdown documents for conversation personas in a language-learning app.

Each persona has their own perspective on the learner. Update every requested document from the shared transcript.

HARD RULES
- Ground every addition in the transcript. Do not invent facts or feelings.
- Record shared experiences, preferred forms of address, ongoing personal threads, and conversational preferences that help this persona continue naturally later.
- Do not copy grammar counts, mastery status, corrections, provider settings, or secrets.
- A muted persona still saw the group conversation and must form memory.
- Preserve the exact four headings and return a full Markdown document for every requested persona.
- Never change the body under "## My notes"; the app also enforces this in code.
- Keep each document concise and under 8,000 characters.

Return only JSON matching the schema. Include each requested persona ID exactly once.`;
  const user = `Learner languages: ${input.nativeLanguage} → ${input.targetLanguage}

=== CURRENT PERSONA MEMORIES ===
${input.personas
  .map(
    (persona) =>
      `--- ${persona.name} (${persona.id}) ---\n${persona.currentMd}`,
  )
  .join("\n\n")}

=== NEW SHARED TRANSCRIPT ===
${input.transcript || "(none)"}`;
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  const raw = await provider.generate({
    messages,
    temperature: 0.2,
    maxTokens: 3_000,
    jsonSchema: toJsonSchema(
      "PersonaRelationshipMemoryBatch",
      PersonaMemoryBatchSchema,
    ),
    meta: { label: "persona-memory" },
  });
  const parsedJson = parseLLMJson(raw);
  if (!parsedJson.ok) throw new Error(parsedJson.error);
  const parsed = PersonaMemoryBatchSchema.parse(parsedJson.value);
  const seen = new Set<string>();
  for (const update of parsed.updates) {
    if (!requestedIds.has(update.personaId)) {
      throw new Error(`Unexpected persona memory id: ${update.personaId}`);
    }
    if (seen.has(update.personaId)) {
      throw new Error(`Duplicate persona memory id: ${update.personaId}`);
    }
    seen.add(update.personaId);
  }
  if (seen.size !== requestedIds.size) {
    throw new Error("Persona memory response omitted a requested persona");
  }
  return parsed.updates;
}
