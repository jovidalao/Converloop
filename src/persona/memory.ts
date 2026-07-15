import { invoke } from "@tauri-apps/api/core";

export const PERSONA_MEMORY_SECTIONS = [
  "Shared context",
  "Ongoing threads",
  "Preferences this persona noticed",
  "My notes",
] as const;

export type PersonaMemorySection = (typeof PERSONA_MEMORY_SECTIONS)[number];
export type PersonaMemorySections = Record<PersonaMemorySection, string>;

export const PERSONA_MEMORY_MAX_CHARS = 8_000;
export const PERSONA_MEMORY_PROMPT_CHARS = 2_500;

export function defaultPersonaMemory(): string {
  return `# Relationship memory

## Shared context

## Ongoing threads

## Preferences this persona noticed

## My notes
`;
}

function stripFences(md: string): string {
  const trimmed = md.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed
    .replace(/^```(?:markdown|md)?\s*\n/i, "")
    .replace(/\n```\s*$/, "")
    .trim();
}

export function extractPersonaMemorySections(
  md: string,
): Partial<PersonaMemorySections> {
  const sections: Partial<PersonaMemorySections> = {};
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let current: PersonaMemorySection | null = null;
  let body: string[] = [];
  const flush = () => {
    if (current) sections[current] = body.join("\n").trim();
    body = [];
  };
  for (const line of lines) {
    const match = line.match(/^##\s+(.+?)\s*$/);
    if (match) {
      flush();
      current = PERSONA_MEMORY_SECTIONS.includes(
        match[1] as PersonaMemorySection,
      )
        ? (match[1] as PersonaMemorySection)
        : null;
      continue;
    }
    if (current) body.push(line);
  }
  flush();
  return sections;
}

function serializePersonaMemory(sections: PersonaMemorySections): string {
  const body = PERSONA_MEMORY_SECTIONS.map((title) => {
    const value = sections[title].trim();
    return `## ${title}${value ? `\n${value}` : ""}`;
  }).join("\n\n");
  return `# Relationship memory\n\n${body}\n`;
}

function completeSections(
  sections: Partial<PersonaMemorySections>,
): sections is PersonaMemorySections {
  return PERSONA_MEMORY_SECTIONS.every((title) => title in sections);
}

export function validatePersonaMemoryUpdate(
  currentMd: string,
  proposedMd: string,
): string {
  const proposed = stripFences(proposedMd);
  if (proposed.length > PERSONA_MEMORY_MAX_CHARS) {
    throw new Error("Persona relationship memory is too long");
  }
  const proposedSections = extractPersonaMemorySections(proposed);
  if (!completeSections(proposedSections)) {
    const missing = PERSONA_MEMORY_SECTIONS.find(
      (title) => !(title in proposedSections),
    );
    throw new Error(
      `Persona relationship memory is missing section: ${missing}`,
    );
  }
  const currentSections = extractPersonaMemorySections(currentMd);
  proposedSections["My notes"] = currentSections["My notes"] ?? "";
  const next = serializePersonaMemory(proposedSections);
  if (next.length > PERSONA_MEMORY_MAX_CHARS) {
    throw new Error("Persona relationship memory is too long");
  }
  return next;
}

function clipAtLine(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text.trim();
  const clipped = text.slice(0, Math.max(0, maxChars));
  const lastLine = clipped.lastIndexOf("\n");
  return (lastLine > 80 ? clipped.slice(0, lastLine) : clipped).trimEnd();
}

export function personaMemorySlice(
  md: string,
  opts: { maxChars?: number } = {},
): string {
  const maxChars = Math.max(200, opts.maxChars ?? PERSONA_MEMORY_PROMPT_CHARS);
  const clean = md.trim() || defaultPersonaMemory().trim();
  if (clean.length <= maxChars) return clean;

  const sections = extractPersonaMemorySections(clean);
  const notesBody = sections["My notes"]?.trim() ?? "";
  const notes = notesBody ? `## My notes\n${notesBody}` : "";
  const withoutNotes = PERSONA_MEMORY_SECTIONS.slice(0, 3)
    .map((title) => {
      const body = sections[title]?.trim() ?? "";
      return `## ${title}${body ? `\n${body}` : ""}`;
    })
    .join("\n\n");
  const marker = "[Relationship memory trimmed for prompt budget]";
  const notesBudget = notes
    ? Math.min(notes.length, Math.max(100, Math.floor(maxChars * 0.4)))
    : 0;
  const clippedNotes = notes ? clipAtLine(notes, notesBudget) : "";
  const headBudget = Math.max(
    80,
    maxChars - marker.length - clippedNotes.length - 4,
  );
  const result = [clipAtLine(withoutNotes, headBudget), marker, clippedNotes]
    .filter(Boolean)
    .join("\n\n");
  return result.length <= maxChars ? result : clipAtLine(result, maxChars);
}

export async function readPersonaMemory(id: string): Promise<string> {
  const raw = await invoke<string | null>("read_persona_memory", { id });
  return raw?.trim() ? raw : defaultPersonaMemory();
}

export async function writePersonaMemory(
  id: string,
  content: string,
): Promise<void> {
  const current = await readPersonaMemory(id);
  const validated = validatePersonaMemoryUpdate(current, content);
  await invoke<void>("write_persona_memory", { id, content: validated });
}

export async function restorePersonaMemory(
  id: string,
  content: string,
): Promise<void> {
  const validated = validatePersonaMemoryUpdate(content, content);
  await invoke<void>("write_persona_memory", { id, content: validated });
}

/** Save a document edited directly by the user, including the protected My notes section. */
export async function writeUserPersonaMemory(
  id: string,
  content: string,
): Promise<void> {
  const validated = validatePersonaMemoryUpdate(content, content);
  await invoke<void>("write_persona_memory", { id, content: validated });
}

export const deletePersonaMemory = (id: string) =>
  invoke<void>("delete_persona_memory", { id });

export const listPersonaMemoryIds = () =>
  invoke<string[]>("list_persona_memory_ids");
