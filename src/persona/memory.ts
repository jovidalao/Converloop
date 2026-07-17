import { invoke } from "@tauri-apps/api/core";

// Legacy relationship-memory files are never read or written. These two
// commands exist only so upgrades and backup restore can purge old files.
export const deletePersonaMemory = (id: string) =>
  invoke<void>("delete_persona_memory", { id });

export const listPersonaMemoryIds = () =>
  invoke<string[]>("list_persona_memory_ids");
