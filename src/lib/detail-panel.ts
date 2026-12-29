import { useSyncExternalStore } from "react";

// The window has one contextual detail area. Correction, explanation, reply
// ideas and lookup all open there. Owners keep their own content and portal it
// in through <Detail>; this store only knows which ids are open, so a detail
// closes on its own when the message it describes goes away.
export interface DetailState {
  /** Bottom to top. Only the last id is on screen; the rest wait behind "back". */
  stack: readonly string[];
  /** Keyboard opens move focus into the panel; mouse opens leave the caret alone. */
  focus: boolean;
}

const CLOSED: DetailState = { stack: [], focus: false };
let state = CLOSED;
let slot: HTMLElement | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of [...listeners]) listener();
}

function update(stack: readonly string[], focus = false) {
  state = stack.length > 0 ? { stack, focus } : CLOSED;
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getDetailState(): DetailState {
  return state;
}

/** Opening from the page replaces what is there; opening from inside stacks on top. */
export function openDetail(
  id: string,
  { nested = false, focus = false } = {},
): void {
  update(
    nested ? [...state.stack.filter((open) => open !== id), id] : [id],
    focus,
  );
}

export function closeDetail(): void {
  if (state.stack.length > 0) update([]);
}

export function backDetail(): void {
  if (state.stack.length > 0) update(state.stack.slice(0, -1), true);
}

/** The owner went away or its content no longer applies. */
export function dropDetail(id: string): void {
  if (state.stack.includes(id))
    update(state.stack.filter((open) => open !== id));
}

export function setDetailSlot(element: HTMLElement | null): void {
  slot = element;
  notify();
}

export function useDetailState(): DetailState {
  return useSyncExternalStore(subscribe, getDetailState);
}

export function useDetailSlot(): HTMLElement | null {
  return useSyncExternalStore(subscribe, () => slot);
}

// A primitive snapshot, so opening one detail never re-renders every message.
export function useDetailVisibility(id: string): "closed" | "behind" | "top" {
  return useSyncExternalStore(subscribe, () =>
    state.stack.at(-1) === id
      ? "top"
      : state.stack.includes(id)
        ? "behind"
        : "closed",
  );
}
