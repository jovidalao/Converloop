import {
  ArrowLeftIcon,
  ChevronDownIcon,
  PlusIcon,
  SparklesIcon,
  UsersRoundIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { useTranslation } from "@/i18n";
import type { PersonaAgentMeta } from "../db/persona-agents";
import { PracticeStats } from "./PracticeStats";
import { type ProviderKind, ProviderStatus } from "./ProviderStatus";
import { toggleGroupPersonaSelection } from "./persona-chat-ui";
import { TopicStartScreen } from "./TopicStartScreen";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Input } from "./ui/input";

// New-chat start page (shown on an empty practice draft): a status line with the active LLM/TTS/STT providers at the
// top (matching the other start pages), a Claude-style greeting hero (icon + a time-of-day greeting/encouragement
// line), the practice-stats card, and a set of recommended conversation-topic chips generated in the background from
// the learner's profile and recent topics. Picking a chip materializes the conversation and the AI opens the chat on
// that topic; typing a first message in the composer below starts a normal turn instead.
export function NewChatStartScreen({
  topics,
  refreshing,
  busy,
  onPick,
  onRefresh,
  onOpenProviderSettings,
  personas,
  selectedPersonaIds,
  groupTitle,
  onPersonaSelectionChange,
  onGroupTitleChange,
  onCreateGroup,
  onOpenPersonaSettings,
}: {
  /** null = nothing to show yet; [] = none (silently degrade to type-your-own). */
  topics: string[] | null;
  /** A fresh recommendation fetch is in flight — show the loading skeletons while there are no chips. */
  refreshing: boolean;
  busy: boolean;
  onPick: (topic: string) => void;
  onRefresh: () => void;
  /** Open the settings section for the clicked provider summary item (LLM / TTS / STT). */
  onOpenProviderSettings?: (kind: ProviderKind) => void;
  personas: PersonaAgentMeta[];
  selectedPersonaIds: string[];
  groupTitle: string;
  onPersonaSelectionChange: (ids: string[]) => void;
  onGroupTitleChange: (title: string) => void;
  onCreateGroup?: (ids: string[], title: string) => Promise<void>;
  onOpenPersonaSettings?: () => void;
}) {
  const { t } = useTranslation();
  const [groupPicking, setGroupPicking] = useState(false);
  const [groupDraft, setGroupDraft] = useState<string[]>(selectedPersonaIds);
  const [groupCreating, setGroupCreating] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const available = personas.filter(
    (persona) => persona.enabled === 1 && persona.deletedAt == null,
  );
  const selected = selectedPersonaIds
    .map((id) => available.find((persona) => persona.id === id))
    .filter((persona): persona is PersonaAgentMeta => !!persona);
  const recent = useMemo(
    () =>
      [...available]
        .filter((persona) => persona.lastUsedAt != null)
        .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))
        .slice(0, 3),
    [available],
  );
  const hour = new Date().getHours();
  const greeting =
    hour < 5
      ? t("newChat.greetingNight")
      : hour < 12
        ? t("newChat.greetingMorning")
        : hour < 18
          ? t("newChat.greetingAfternoon")
          : t("newChat.greetingEvening");

  if (groupPicking) {
    const chosen = groupDraft
      .map((id) => available.find((persona) => persona.id === id))
      .filter((persona): persona is PersonaAgentMeta => !!persona);
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-4">
        <ProviderStatus onOpen={onOpenProviderSettings} />
        <div className="flex items-start gap-3 border-b border-border/70 pb-4">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="mt-0.5 shrink-0"
            onClick={() => setGroupPicking(false)}
            aria-label={t("common.back")}
          >
            <ArrowLeftIcon className="size-4" />
          </Button>
          <div>
            <h2 className="m-0 text-ui-title font-semibold">
              {t("newChat.groupTitle")}
            </h2>
            <p className="mt-1 mb-0 text-ui-body text-ui-muted">
              {t("newChat.groupDescription")}
            </p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {available.map((persona) => {
            const checked = groupDraft.includes(persona.id);
            return (
              <button
                key={persona.id}
                type="button"
                className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                  checked
                    ? "border-primary bg-primary/5"
                    : "border-border/70 hover:bg-accent"
                }`}
                onClick={() =>
                  setGroupDraft((current) =>
                    toggleGroupPersonaSelection(current, persona.id),
                  )
                }
              >
                <span className="text-2xl" aria-hidden>
                  {persona.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-ui-body font-medium">
                    {persona.name}
                  </span>
                  <span className="mt-0.5 block text-ui-caption leading-snug text-ui-muted">
                    {persona.description}
                  </span>
                </span>
                <span
                  className={`mt-1 size-4 rounded-full border ${checked ? "border-primary bg-primary shadow-[inset_0_0_0_3px_var(--background)]" : "border-border"}`}
                />
              </button>
            );
          })}
        </div>
        <div className="space-y-2">
          <span className="block text-ui-meta font-medium text-ui-muted">
            {t("newChat.groupName")}
          </span>
          <Input
            aria-label={t("newChat.groupName")}
            value={groupTitle}
            onChange={(event) => onGroupTitleChange(event.target.value)}
            placeholder={t("newChat.groupNamePlaceholder")}
          />
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-4">
          <span className="min-w-0 text-ui-caption text-ui-muted">
            {groupError ?? t("newChat.groupSelected", { n: chosen.length })}
          </span>
          <Button
            disabled={groupCreating || chosen.length < 2 || chosen.length > 4}
            onClick={() => {
              setGroupCreating(true);
              setGroupError(null);
              onPersonaSelectionChange(groupDraft);
              void (
                onCreateGroup?.(groupDraft, groupTitle) ?? Promise.resolve()
              )
                .then(() => setGroupPicking(false))
                .catch((error: unknown) =>
                  setGroupError(
                    error instanceof Error ? error.message : String(error),
                  ),
                )
                .finally(() => setGroupCreating(false));
            }}
          >
            <UsersRoundIcon className="size-4" />
            {groupCreating ? t("common.loading") : t("newChat.useGroup")}
          </Button>
        </div>
      </div>
    );
  }

  const personaPicker = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex w-fit max-w-full items-center gap-2 rounded-full border border-border/70 bg-card px-3 py-1.5 text-ui-body shadow-minimal transition-colors hover:bg-accent"
        >
          <span className="flex -space-x-1.5">
            {selected.map((persona) => (
              <span
                key={persona.id}
                className="flex size-6 items-center justify-center rounded-full border border-background bg-muted text-sm"
              >
                {persona.icon}
              </span>
            ))}
          </span>
          <span className="truncate font-medium">
            {selected.length > 1
              ? groupTitle.trim() ||
                selected.map((persona) => persona.name).join(", ")
              : selected[0]?.name || t("newChat.choosePersona")}
          </span>
          <ChevronDownIcon className="size-3.5 shrink-0 text-ui-muted" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        {recent.length > 0 && (
          <>
            <div className="px-2 py-1 text-ui-caption font-medium text-ui-muted">
              {t("newChat.recentPersonas")}
            </div>
            {recent.map((persona) => (
              <DropdownMenuItem
                key={`recent-${persona.id}`}
                onSelect={() => {
                  onPersonaSelectionChange([persona.id]);
                  onGroupTitleChange("");
                }}
              >
                <span className="text-lg">{persona.icon}</span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {persona.name}
                  </span>
                  <span className="block truncate text-ui-caption text-ui-muted">
                    {persona.description}
                  </span>
                </span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
          </>
        )}
        <div className="px-2 py-1 text-ui-caption font-medium text-ui-muted">
          {t("newChat.allPersonas")}
        </div>
        {available.map((persona) => (
          <DropdownMenuItem
            key={persona.id}
            onSelect={() => {
              onPersonaSelectionChange([persona.id]);
              onGroupTitleChange("");
            }}
          >
            <span className="text-lg">{persona.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{persona.name}</span>
              <span className="block truncate text-ui-caption text-ui-muted">
                {persona.description}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            const seed =
              selectedPersonaIds.length > 1
                ? selectedPersonaIds
                : [
                    ...(selectedPersonaIds[0] ? [selectedPersonaIds[0]] : []),
                    ...available
                      .filter((persona) => persona.id !== selectedPersonaIds[0])
                      .slice(0, 1)
                      .map((persona) => persona.id),
                  ];
            setGroupDraft(seed);
            setGroupPicking(true);
          }}
        >
          <UsersRoundIcon className="size-4" />
          {t("newChat.startGroup")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onOpenPersonaSettings}>
          <PlusIcon className="size-4" />
          {t("newChat.createPersona")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <TopicStartScreen
      header={
        // Provider status sits at the very top, matching the other start pages (training center, listening),
        // then the Claude-style greeting hero below it.
        <div className="flex flex-col gap-4">
          <ProviderStatus onOpen={onOpenProviderSettings} />
          {personaPicker}
          <div className="flex items-center gap-2 text-ui-title font-semibold text-foreground">
            <SparklesIcon className="size-5 shrink-0 text-primary" />
            {greeting}
          </div>
        </div>
      }
      recommendedLabel={t("newChat.recommendedTopics")}
      refreshLabel={t("newChat.refresh")}
      topics={topics}
      refreshing={refreshing}
      busy={busy}
      onPick={onPick}
      onRefresh={onRefresh}
    >
      <PracticeStats />
    </TopicStartScreen>
  );
}
