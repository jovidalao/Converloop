import { closeDetail } from "./detail-panel";

/** Scroll the conversation on screen to one turn and outline it once. */
export function revealTurn(turnId: string): boolean {
  const turn = document.querySelector<HTMLElement>(
    `.chat-transcript [data-turn-id="${CSS.escape(turnId)}"]`,
  );
  // Another page keeps its conversation mounted but not displayed.
  if (!turn?.getClientRects().length) return false;
  // In a narrow window the detail covers the conversation it points at.
  if (turn.closest("[inert]")) closeDetail();
  requestAnimationFrame(() => {
    turn.scrollIntoView({ block: "center" });
    turn.classList.remove("turn-revealed");
    void turn.offsetWidth; // restart the outline when the same turn is revealed twice
    turn.classList.add("turn-revealed");
  });
  return true;
}
