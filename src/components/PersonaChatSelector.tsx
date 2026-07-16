import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  LogOutIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  UsersRoundIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { useTranslation } from "@/i18n";
import type { PersonaAgentMeta } from "../db/persona-agents";
import {
  leaveConversationParticipant,
  type ResolvedConversationParticipant,
  setParticipantMuted,
} from "../db/persona-chat";
import {
  compactPersonaSelection,
  personaPickerSections,
  toggleGroupPersonaSelection,
} from "./persona-chat-ui";
import { Button } from "./ui/button";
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
import { Input } from "./ui/input";

interface PersonaChatSelectorProps {
  conversationId: string;
  title?: string;
  isDraft: boolean;
  disabled?: boolean;
  personas: PersonaAgentMeta[];
  participants: ResolvedConversationParticipant[];
  draftPersonaIds: string[];
  draftGroupTitle: string;
  onDraftPersonaIdsChange: (ids: string[]) => void;
  onDraftGroupTitleChange: (title: string) => void;
  onCreateGroup?: (ids: string[], title: string) => Promise<void>;
  onParticipantsChanged: () => void | Promise<void>;
  onStartNewConversation?: (personaId: string) => void;
  onOpenPersonaSettings?: () => void;
}

function PersonaRow({
  persona,
}: {
  persona: Pick<PersonaAgentMeta, "name" | "icon" | "description">;
}) {
  return (
    <>
      <span className="text-lg" aria-hidden>
        {persona.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{persona.name}</span>
        <span className="block truncate text-ui-caption text-ui-muted">
          {persona.description}
        </span>
      </span>
    </>
  );
}

export function PersonaChatSelector({
  conversationId,
  title,
  isDraft,
  disabled = false,
  personas,
  participants,
  draftPersonaIds,
  draftGroupTitle,
  onDraftPersonaIdsChange,
  onDraftGroupTitleChange,
  onCreateGroup,
  onParticipantsChanged,
  onStartNewConversation,
  onOpenPersonaSettings,
}: PersonaChatSelectorProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [groupEditing, setGroupEditing] = useState(false);
  const [groupDraft, setGroupDraft] = useState<string[]>([]);
  const [groupCreating, setGroupCreating] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [participantError, setParticipantError] = useState<string | null>(null);

  const available = useMemo(
    () =>
      personas.filter(
        (persona) => persona.enabled === 1 && persona.deletedAt == null,
      ),
    [personas],
  );
  const current = participants.filter(
    (participant) => participant.leftAt == null,
  );
  const draftSelected = draftPersonaIds.flatMap((id) => {
    const persona = available.find((candidate) => candidate.id === id);
    return persona ? [persona] : [];
  });
  const displayPersonas = isDraft
    ? draftSelected
    : current.map((participant) => participant.persona);
  const conversationIsGroup = isDraft
    ? displayPersonas.length > 1
    : participants.length > 1;
  const compactDisplay = compactPersonaSelection(
    displayPersonas,
    conversationIsGroup ? (isDraft ? draftGroupTitle : (title ?? "")) : "",
  );
  const displayLabel =
    (conversationIsGroup ? (isDraft ? draftGroupTitle : title)?.trim() : "") ||
    compactDisplay.label ||
    t("newChat.choosePersona");
  const { recent, remaining } = personaPickerSections(available);
  const currentIds = new Set(
    current.map((participant) => participant.personaAgentId),
  );
  const otherPersonas = available.filter(
    (persona) => !currentIds.has(persona.id),
  );
  const chosenGroup = groupDraft.flatMap((id) => {
    const persona = available.find((candidate) => candidate.id === id);
    return persona ? [persona] : [];
  });

  function selectDraftPersona(personaId: string) {
    onDraftPersonaIdsChange([personaId]);
    onDraftGroupTitleChange("");
  }

  function startGroupEditor() {
    const seed =
      draftPersonaIds.length > 1
        ? draftPersonaIds
        : [
            ...(draftPersonaIds[0] ? [draftPersonaIds[0]] : []),
            ...available
              .filter((persona) => persona.id !== draftPersonaIds[0])
              .slice(0, 1)
              .map((persona) => persona.id),
          ];
    setGroupDraft(seed);
    setGroupError(null);
    setGroupEditing(true);
  }

  async function createGroup() {
    if (groupCreating || chosenGroup.length < 2 || chosenGroup.length > 4)
      return;
    setGroupCreating(true);
    setGroupError(null);
    onDraftPersonaIdsChange(groupDraft);
    try {
      await onCreateGroup?.(groupDraft, draftGroupTitle);
      setOpen(false);
    } catch (error) {
      setGroupError(error instanceof Error ? error.message : String(error));
    } finally {
      setGroupCreating(false);
    }
  }

  async function toggleMuted(participant: ResolvedConversationParticipant) {
    setParticipantError(null);
    try {
      await setParticipantMuted(
        conversationId,
        participant.personaAgentId,
        participant.muted !== 1,
      );
      await onParticipantsChanged();
    } catch (error) {
      setParticipantError(
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  async function leave(participant: ResolvedConversationParticipant) {
    setParticipantError(null);
    try {
      await leaveConversationParticipant(
        conversationId,
        participant.personaAgentId,
      );
      await onParticipantsChanged();
    } catch (error) {
      setParticipantError(
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setGroupEditing(false);
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className="flex h-8 min-w-0 max-w-[min(34vw,10rem)] items-center gap-1.5 rounded-full px-2 text-ui-muted transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
          aria-label={t("newChat.choosePersona")}
          title={displayLabel}
        >
          <span className="flex shrink-0 -space-x-1">
            {compactDisplay.icons.slice(0, 3).map((icon, index) => (
              <span
                // A persona can only occur once in a conversation; index also
                // distinguishes two personas that intentionally share an icon.
                key={`${displayPersonas[index]?.id ?? icon}-${index}`}
                className="flex size-5 items-center justify-center rounded-full border border-background bg-muted text-xs"
              >
                {icon}
              </span>
            ))}
          </span>
          <span className="min-w-0 truncate text-ui-meta">{displayLabel}</span>
          <ChevronDownIcon className="size-2.5 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={6}
        className="w-80 max-w-[min(92vw,24rem)]"
      >
        {groupEditing ? (
          <div className="max-h-[min(70vh,32rem)] overflow-y-auto p-1">
            <div className="mb-2 flex items-start gap-2 border-b border-border/70 pb-2">
              <button
                type="button"
                className="mt-0.5 rounded-md p-1 text-ui-muted transition-colors hover:bg-accent hover:text-foreground"
                onClick={() => setGroupEditing(false)}
                aria-label={t("common.back")}
              >
                <ArrowLeftIcon className="size-4" />
              </button>
              <div className="min-w-0">
                <div className="font-medium">{t("newChat.groupTitle")}</div>
                <div className="mt-0.5 text-ui-caption leading-snug text-ui-muted">
                  {t("newChat.groupDescription")}
                </div>
              </div>
            </div>
            <div className="space-y-1">
              {available.map((persona) => {
                const checked = groupDraft.includes(persona.id);
                return (
                  <button
                    key={persona.id}
                    type="button"
                    className={`flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors ${
                      checked ? "bg-accent" : "hover:bg-accent/70"
                    }`}
                    onClick={() =>
                      setGroupDraft((selected) =>
                        toggleGroupPersonaSelection(selected, persona.id),
                      )
                    }
                  >
                    <PersonaRow persona={persona} />
                    <span
                      className={`mt-1 flex size-4 shrink-0 items-center justify-center rounded-full border ${
                        checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border"
                      }`}
                    >
                      {checked && <CheckIcon className="size-2.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 space-y-1.5 border-t border-border/70 pt-3">
              <span className="block text-ui-meta font-medium text-ui-muted">
                {t("newChat.groupName")}
              </span>
              <Input
                value={draftGroupTitle}
                onChange={(event) =>
                  onDraftGroupTitleChange(event.target.value)
                }
                onKeyDown={(event) => event.stopPropagation()}
                placeholder={t("newChat.groupNamePlaceholder")}
                aria-label={t("newChat.groupName")}
              />
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="min-w-0 text-ui-caption text-ui-muted">
                {groupError ??
                  t("newChat.groupSelected", { n: chosenGroup.length })}
              </span>
              <Button
                type="button"
                size="sm"
                disabled={
                  groupCreating ||
                  chosenGroup.length < 2 ||
                  chosenGroup.length > 4
                }
                onClick={() => void createGroup()}
              >
                <UsersRoundIcon className="size-4" />
                {groupCreating ? t("common.loading") : t("newChat.useGroup")}
              </Button>
            </div>
          </div>
        ) : isDraft ? (
          <>
            {recent.length > 0 && (
              <>
                <div className="px-2 py-1 text-ui-caption font-medium text-ui-muted">
                  {t("newChat.recentPersonas")}
                </div>
                {recent.map((persona) => (
                  <DropdownMenuItem
                    key={`recent-${persona.id}`}
                    onSelect={() => selectDraftPersona(persona.id)}
                  >
                    <PersonaRow persona={persona} />
                    {draftPersonaIds.length === 1 &&
                      draftPersonaIds[0] === persona.id && (
                        <CheckIcon className="size-3.5 text-primary" />
                      )}
                  </DropdownMenuItem>
                ))}
                {remaining.length > 0 && <DropdownMenuSeparator />}
              </>
            )}
            {remaining.length > 0 && (
              <>
                <div className="px-2 py-1 text-ui-caption font-medium text-ui-muted">
                  {t("newChat.allPersonas")}
                </div>
                {remaining.map((persona) => (
                  <DropdownMenuItem
                    key={persona.id}
                    onSelect={() => selectDraftPersona(persona.id)}
                  >
                    <PersonaRow persona={persona} />
                    {draftPersonaIds.length === 1 &&
                      draftPersonaIds[0] === persona.id && (
                        <CheckIcon className="size-3.5 text-primary" />
                      )}
                  </DropdownMenuItem>
                ))}
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                startGroupEditor();
              }}
            >
              <UsersRoundIcon className="size-4" />
              {t("newChat.startGroup")}
            </DropdownMenuItem>
            {onOpenPersonaSettings && (
              <DropdownMenuItem onSelect={onOpenPersonaSettings}>
                <PlusIcon className="size-4" />
                {t("newChat.createPersona")}
              </DropdownMenuItem>
            )}
          </>
        ) : (
          <>
            <div className="px-2 py-1.5 text-ui-caption font-medium text-ui-muted">
              {conversationIsGroup
                ? t("chat.groupMembers")
                : t("chat.currentPersona")}
            </div>
            {current.map((participant) =>
              conversationIsGroup ? (
                <DropdownMenuSub key={participant.personaAgentId}>
                  <DropdownMenuSubTrigger className="items-start">
                    <PersonaRow persona={participant.persona} />
                    {participant.muted === 1 && (
                      <span className="text-ui-caption text-ui-muted">
                        {t("chat.personaMuted")}
                      </span>
                    )}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-56">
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
                  <PersonaRow persona={participant.persona} />
                </div>
              ),
            )}
            {participantError && (
              <div className="px-2 py-1 text-ui-caption text-destructive">
                {participantError}
              </div>
            )}
            {otherPersonas.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <div className="px-2 py-1 text-ui-caption font-medium text-ui-muted">
                  {t("chat.startNewWith")}
                </div>
                {otherPersonas.map((persona) => (
                  <DropdownMenuItem
                    key={persona.id}
                    onSelect={() => onStartNewConversation?.(persona.id)}
                  >
                    <MessageSquarePlusIcon className="size-4" />
                    <span className="truncate">
                      {t("chat.startWithPersona", { name: persona.name })}
                    </span>
                  </DropdownMenuItem>
                ))}
              </>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
