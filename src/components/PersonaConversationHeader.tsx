import {
  ChevronDownIcon,
  LogOutIcon,
  MessageSquarePlusIcon,
} from "lucide-react";
import { useTranslation } from "@/i18n";
import type { PersonaAgentMeta } from "../db/persona-agents";
import {
  leaveConversationParticipant,
  type ResolvedConversationParticipant,
  setParticipantMuted,
} from "../db/persona-chat";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export function PersonaConversationHeader({
  conversationId,
  title,
  participants,
  availablePersonas,
  onParticipantsChanged,
  onStartNewConversation,
}: {
  conversationId: string;
  title?: string;
  participants: ResolvedConversationParticipant[];
  availablePersonas: PersonaAgentMeta[];
  onParticipantsChanged: () => void;
  onStartNewConversation?: (personaId: string) => void;
}) {
  const { t } = useTranslation();
  const current = participants.filter(
    (participant) => participant.leftAt == null,
  );
  if (current.length === 0) return null;
  const group = participants.length > 1;
  const currentIds = new Set(
    current.map((participant) => participant.personaAgentId),
  );
  const others = availablePersonas.filter(
    (persona) =>
      persona.enabled === 1 &&
      persona.deletedAt == null &&
      !currentIds.has(persona.id),
  );

  async function toggleMuted(participant: ResolvedConversationParticipant) {
    await setParticipantMuted(
      conversationId,
      participant.personaAgentId,
      participant.muted !== 1,
    );
    onParticipantsChanged();
  }

  async function leave(participant: ResolvedConversationParticipant) {
    await leaveConversationParticipant(
      conversationId,
      participant.personaAgentId,
    );
    onParticipantsChanged();
  }

  return (
    <div className="flex shrink-0 items-center justify-center border-b border-border/60 px-4 py-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex max-w-full items-center gap-2 rounded-full px-2.5 py-1 transition-colors hover:bg-accent"
          >
            <span className="flex -space-x-1.5">
              {current.map((participant) => (
                <span
                  key={participant.personaAgentId}
                  className="flex size-7 items-center justify-center rounded-full border border-background bg-muted text-sm"
                  title={participant.persona.name}
                >
                  {participant.persona.icon}
                </span>
              ))}
            </span>
            <span className="max-w-72 truncate text-ui-body font-medium">
              {group
                ? title?.trim() ||
                  current
                    .map((participant) => participant.persona.name)
                    .join(", ")
                : current[0].persona.name}
            </span>
            <ChevronDownIcon className="size-3.5 text-ui-muted" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-80">
          <div className="px-2 py-1.5 text-ui-caption font-medium text-ui-muted">
            {group ? t("chat.groupMembers") : t("chat.currentPersona")}
          </div>
          {current.map((participant) =>
            group ? (
              <DropdownMenuSub key={participant.personaAgentId}>
                <DropdownMenuSubTrigger className="items-start">
                  <span className="text-lg">{participant.persona.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {participant.persona.name}
                      {participant.muted === 1
                        ? ` · ${t("chat.personaMuted")}`
                        : ""}
                    </span>
                    <span className="block truncate text-ui-caption text-ui-muted">
                      {participant.persona.description}
                    </span>
                  </span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-52">
                  <DropdownMenuItem
                    onSelect={() => void toggleMuted(participant)}
                  >
                    {participant.muted === 1
                      ? t("chat.unmutePersona")
                      : t("chat.mutePersona")}
                  </DropdownMenuItem>
                  {current.length > 1 && (
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => void leave(participant)}
                    >
                      <LogOutIcon className="size-3.5" />
                      {t("chat.removePersona", {
                        name: participant.persona.name,
                      })}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ) : (
              <div
                key={participant.personaAgentId}
                className="flex items-start gap-2.5 px-2 py-2"
              >
                <span className="text-lg">{participant.persona.icon}</span>
                <span className="min-w-0">
                  <span className="block font-medium">
                    {participant.persona.name}
                  </span>
                  <span className="block text-ui-caption leading-snug text-ui-muted">
                    {participant.persona.description}
                  </span>
                </span>
              </div>
            ),
          )}
          {others.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <div className="px-2 py-1 text-ui-caption font-medium text-ui-muted">
                {t("chat.startNewWith")}
              </div>
              {others.map((persona) => (
                <DropdownMenuItem
                  key={persona.id}
                  onSelect={() => onStartNewConversation?.(persona.id)}
                >
                  <MessageSquarePlusIcon className="size-4" />
                  <span>
                    {t("chat.startWithPersona", { name: persona.name })}
                  </span>
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
