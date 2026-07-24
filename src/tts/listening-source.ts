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
