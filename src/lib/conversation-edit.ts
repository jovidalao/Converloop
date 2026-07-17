export type EditMessagePosition = "latest" | "earlier" | "unavailable";

/**
 * Classifies a persisted exchange for the edit UI. An exchange without user
 * text was initiated by the app and must never expose user-message editing.
 * "Latest" means the final persisted exchange, not merely the last exchange
 * with user text: a newer app-authored exchange still makes editing destructive.
 */
export function editMessagePosition(
  turns: readonly { id: string; userText: string }[],
  turnId: string,
): EditMessagePosition {
  const index = turns.findIndex((turn) => turn.id === turnId);
  if (index < 0 || !turns[index].userText.trim()) return "unavailable";
  return index === turns.length - 1 ? "latest" : "earlier";
}

/**
 * Splits an already-deterministically-ordered conversation at a turn id.
 * Using the actual array position avoids deleting sibling turns that happen to
 * share the same millisecond timestamp.
 */
export function splitConversationAtTurn<T extends { id: string }>(
  turns: readonly T[],
  turnId: string,
): { before: T[]; fromTarget: T[] } | null {
  const index = turns.findIndex((turn) => turn.id === turnId);
  if (index < 0) return null;
  return {
    before: turns.slice(0, index),
    fromTarget: turns.slice(index),
  };
}

/**
 * Returns the history visible at a message-level action point. The selected
 * exchange is included, but later exchanges are not: a continuation must not
 * learn about the future of the source conversation.
 *
 * A null id preserves the legacy session-scoped behavior and returns all
 * history. A stale non-null id is rejected instead of silently widening scope.
 */
export function conversationHistoryThroughTurn<T extends { id: string }>(
  turns: readonly T[],
  turnId: string | null | undefined,
): T[] | null {
  if (!turnId) return [...turns];
  const split = splitConversationAtTurn(turns, turnId);
  if (!split) return null;
  return [...split.before, split.fromTarget[0]];
}
