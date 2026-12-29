// Tiny in-process event bus between the data layer and views that mirror it.
// Observer annotations, write proposals, and input hints are committed to the DB
// asynchronously (after the turn persists); instead of views polling on a timer,
// the writers emit an event here and subscribers refetch once. Module-level (not
// window events) so non-DOM code and tests can use it directly.

export interface LookupRequest {
  /** Empty: ask the learner which word they mean. */
  term: string;
  /** The message or sentence the term is read in. */
  context: string;
  conversationId?: string;
  turnId?: string;
  /** Asked from inside another detail, so "back" returns to it. */
  nested?: boolean;
  focus?: boolean;
}

interface AppEventPayloads {
  /** A turn_annotation or memory_proposal row was written/updated. */
  "learning-data-changed": { turnId?: string };
  /** Input hints for a conversation were (re)generated and cached. */
  "input-hints-changed": { conversationId: string };
  /** A detailed guide became visible; the next learner turn is model-assisted. */
  "reply-ideas-shown": { conversationId: string };
  /** Put a suggested line into the current draft for the learner to finish. */
  "draft-insert": { text: string };
  /** Open the lookup detail for a word or phrase in its sentence. */
  "lookup-requested": LookupRequest;
}

export type AppEventName = keyof AppEventPayloads;

type Listener<E extends AppEventName> = (payload: AppEventPayloads[E]) => void;

const listeners = new Map<AppEventName, Set<Listener<AppEventName>>>();

export function onAppEvent<E extends AppEventName>(
  event: E,
  listener: Listener<E>,
): () => void {
  let set = listeners.get(event);
  if (!set) {
    set = new Set();
    listeners.set(event, set);
  }
  set.add(listener as Listener<AppEventName>);
  return () => {
    set.delete(listener as Listener<AppEventName>);
  };
}

export function emitAppEvent<E extends AppEventName>(
  event: E,
  payload: AppEventPayloads[E],
): void {
  const set = listeners.get(event);
  if (!set) return;
  for (const listener of [...set]) {
    try {
      listener(payload);
    } catch {
      // A broken subscriber must not break the writer (emits happen on the data path).
    }
  }
}
