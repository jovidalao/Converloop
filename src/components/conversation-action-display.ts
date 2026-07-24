import type { TFunction } from "@/i18n";
import type { ActionAgent } from "../runtime";

export function conversationActionLabel(
  _actionId: string,
  fallback: string,
  _t: TFunction,
): string {
  return fallback;
}

export function conversationActionDescription(
  _actionId: string,
  fallback: string | undefined,
  _t: TFunction,
): string | undefined {
  return fallback;
}

export function conversationActionDisplay(action: ActionAgent, t: TFunction) {
  return {
    label: conversationActionLabel(action.id, action.label, t),
    description: conversationActionDescription(
      action.id,
      action.description,
      t,
    ),
  };
}
