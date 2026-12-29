import type { ConversationMeta } from "../db/conversations";
import { loadChatHistory } from "../db/turns";
import { buildConversationItems, type ListeningItem } from "./listening";

export async function loadConversationListeningItems(
  conversation: ConversationMeta,
  limit = 500,
): Promise<ListeningItem[]> {
  const history = await loadChatHistory(conversation.id, limit);
  return buildConversationItems(conversation, history);
}

// How many recent conversations feed a review page before the learner picks any.
const DEFAULT_RECENT = 20;

/** The most recently active conversations, newest first. */
export function recentConversationIds(
  conversations: readonly ConversationMeta[],
): string[] {
  return [...conversations]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, DEFAULT_RECENT)
    .map((c) => c.id);
}
