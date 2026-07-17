import { deletePersonaMemory, listPersonaMemoryIds } from "../persona/memory";
import { readProfileRaw, writeProfile } from "./profile";
import { learningOnlyProfile } from "./sanity";

/** Purge retired relationship memory and rewrite legacy profiles without
 * personal-life sections. Conversation history and language mastery stay intact. */
export async function enforceLearningOnlyMemory(): Promise<void> {
  const raw = await readProfileRaw();
  if (raw?.trim()) {
    const safe = learningOnlyProfile(raw);
    if (safe !== raw) await writeProfile(safe);
  }
  for (const id of await listPersonaMemoryIds()) {
    await deletePersonaMemory(id);
  }
}
