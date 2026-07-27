import type { DrillDefinition, DrillSpeakTarget } from "./types";

export function drillAutoSpeakEnabled(
  drill: Pick<DrillDefinition, "autoSpeak"> | null | undefined,
  globalAutoSpeak: boolean,
): boolean {
  if (!drill || drill.autoSpeak === "inherit") return globalAutoSpeak;
  return drill.autoSpeak === "always";
}

export function selectDrillSpeechText(
  reply: string,
  target: DrillSpeakTarget,
): string {
  if (target === "full") return reply.trim();
  const lines = reply.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line) return line;
  }
  return "";
}
