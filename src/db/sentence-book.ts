import { desc, eq } from "drizzle-orm";
import { db } from "./client";
import { conversation, turn } from "./schema";
import { parseTurnAnalysis, productionTurnInLanguage } from "./turns";
export type Entry = {
  id: string;
  conversationId: string;
  title: string;
  original: string;
  text: string;
  notes: string[];
  side: "mine" | "partner";
};
type Row = {
  id: string;
  conversationId: string;
  title: string;
  userInput: string;
  reply: string;
  analysisJson: string | null;
  modifiers: string | null;
};
function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
// Newest first. Derive from the source so edits and deletions never leave separate copies.
export function sentenceEntries(rows: Row[], seen = new Set<string>()) {
  const result: Entry[] = [];
  for (const row of rows) {
    const { id, conversationId, title } = row;
    if (row.modifiers) {
      try {
        const mods = JSON.parse(row.modifiers);
        const def = mods?.drill?.def;
        if (
          mods?.dictation ||
          (def && (def.interaction !== "chat" || def.grading !== "tutor"))
        )
          continue;
      } catch {
        continue;
      }
    }
    const analysis = parseTurnAnalysis(row.analysisJson);
    const original = row.userInput.trim();
    const normalized = (s: string) =>
      s.normalize("NFC").replace(/\s+/g, " ").trim();
    const candidate = [
      analysis?.expression_gap?.target_expression,
      analysis?.natural,
      analysis?.is_correct === false ? analysis.corrected : null,
    ]
      .map(clean)
      .find((s) => s && normalized(s) !== normalized(original));
    if (candidate && !seen.has(`mine:${normalized(candidate)}`)) {
      seen.add(`mine:${normalized(candidate)}`);
      const notes = [
        clean(analysis?.expression_gap?.explanation),
        ...(Array.isArray(analysis?.issues)
          ? analysis.issues.map((i) => clean(i?.explanation))
          : []),
      ].filter(Boolean);
      result.push({
        id,
        conversationId,
        title,
        original,
        text: candidate,
        notes,
        side: "mine",
      });
    }
    const reply = row.reply.trim();
    if (reply && !seen.has(`partner:${normalized(reply)}`)) {
      seen.add(`partner:${normalized(reply)}`);
      result.push({
        id,
        conversationId,
        title,
        original: "",
        text: reply,
        notes: [],
        side: "partner",
      });
    }
  }
  return result;
}
export async function loadBook(scope: string, signal: AbortSignal) {
  const entries: Entry[] = [];
  const seen = new Set<string>();
  for (let offset = 0; !signal.aborted; offset += 250) {
    const rows = await db
      .select({
        id: turn.id,
        conversationId: conversation.id,
        title: conversation.title,
        userInput: turn.userInput,
        reply: turn.reply,
        analysisJson: turn.analysisJson,
        modifiers: conversation.agentModifiersJson,
      })
      .from(turn)
      .innerJoin(conversation, eq(turn.conversationId, conversation.id))
      .where(productionTurnInLanguage(scope))
      .orderBy(desc(turn.createdAt), desc(turn.id))
      .limit(250)
      .offset(offset);
    entries.push(...sentenceEntries(rows, seen));
    if (rows.length < 250) break;
  }
  return entries;
}
