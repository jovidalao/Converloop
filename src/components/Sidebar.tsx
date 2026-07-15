import {
  ArrowLeftIcon,
  BlocksIcon,
  BookOpenCheckIcon,
  BotIcon,
  ChevronRightIcon,
  HeadphonesIcon,
  InfoIcon,
  ListChecksIcon,
  MessageSquareIcon,
  MicIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PencilLineIcon,
  PinIcon,
  PinOffIcon,
  ScrollTextIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  SquarePenIcon,
  SquareSlashIcon,
  TargetIcon,
  Trash2Icon,
  UserRoundIcon,
  UsersRoundIcon,
  Volume2Icon,
  ZapIcon,
} from "lucide-react";
import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useState,
} from "react";
import { type Locale, staticT, useTranslation } from "@/i18n";
import { actionAriaKeyshortcuts, actionShortcutLabel } from "@/lib/app-actions";
import { type ConversationMeta, conversationType } from "../db/conversations";
import { getActions, isAgentEnabled } from "../runtime";
import { useConfirm } from "./confirm";
import { conversationActionDisplay } from "./conversation-action-display";
import { EntityRow } from "./EntityRow";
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

export type MainView =
  | "chat"
  | "profile"
  | "mastery"
  | "learning"
  | "learning-gallery"
  | "listening"
  | "dictation-review"
  | "about"
  | "agents"
  | "settings-logs"
  | "settings-general"
  | "settings-personas"
  | "settings-llm"
  | "settings-stt"
  | "settings-tts"
  | "settings-commands"
  | "settings-customize";

// Relative time: "just now" within the first minute, then stepping up through
// minutes → hours → days → weeks → months → years. Number/unit wording is
// localized via Intl.RelativeTimeFormat.
export function formatRelativeTime(ts: number, locale: Locale): string {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return staticT("sidebar.justNow");
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "always" });
  const min = Math.floor(sec / 60);
  if (min < 60) return rtf.format(-min, "minute");
  const hour = Math.floor(min / 60);
  if (hour < 24) return rtf.format(-hour, "hour");
  const day = Math.floor(hour / 24);
  if (day < 7) return rtf.format(-day, "day");
  const week = Math.floor(day / 7);
  if (day < 30) return rtf.format(-week, "week");
  const month = Math.floor(day / 30);
  if (month < 12) return rtf.format(-month, "month");
  return rtf.format(-Math.floor(day / 365), "year");
}

// Type badge shown on each history row so the conversation kind (plain chat /
// rapid Q&A / dictation / custom learning) is scannable at a glance. Mirrors
// the icons used on the sidebar entries that start each kind.
function conversationTypeIcon(c: ConversationMeta): ReactNode {
  switch (conversationType(c)) {
    case "learning_agent":
      return <BookOpenCheckIcon className="size-3.5 shrink-0" />;
    case "quickfire":
      return <ZapIcon className="size-3.5 shrink-0" />;
    case "dictation":
      return <HeadphonesIcon className="size-3.5 shrink-0" />;
    case "review_drill":
      return <TargetIcon className="size-3.5 shrink-0" />;
    default:
      return <MessageSquareIcon className="size-3.5 shrink-0" />;
  }
}

// Sidebar history groups: pinned rows first, then recency buckets. Computed
// client-side from the already-sorted list (pinned first, then updated_at desc).
type SidebarGroupKey = "pinned" | "today" | "week" | "earlier";

function groupConversations(
  conversations: ConversationMeta[],
): { key: SidebarGroupKey; items: ConversationMeta[] }[] {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfWeek = startOfToday - 6 * 24 * 60 * 60 * 1000;
  const buckets: Record<SidebarGroupKey, ConversationMeta[]> = {
    pinned: [],
    today: [],
    week: [],
    earlier: [],
  };
  for (const c of conversations) {
    if (c.pinned) buckets.pinned.push(c);
    else if (c.updatedAt >= startOfToday) buckets.today.push(c);
    else if (c.updatedAt >= startOfWeek) buckets.week.push(c);
    else buckets.earlier.push(c);
  }
  return (["pinned", "today", "week", "earlier"] as const)
    .map((key) => ({ key, items: buckets[key] }))
    .filter((g) => g.items.length > 0);
}

interface SidebarProps {
  conversations: ConversationMeta[];
  activeId: string;
  newChatActive: boolean;
  view: MainView;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDeriveConversation: (conversationId: string, actionId: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onTogglePin: (id: string, pinned: boolean) => void;
  onOpenView: (view: MainView) => void;
  /** Sidebar is drilled into the settings sub-menu (derived from the active view). */
  settingsMode: boolean;
  /** Leave the settings sub-menu and return to the conversation list / chat. */
  onExitSettings: () => void;
  width: number;
  onResize: (width: number) => void;
  onResizeStart?: () => void;
  onResizeEnd?: () => void;
}

export function Sidebar({
  conversations,
  activeId,
  newChatActive,
  view,
  onSelect,
  onNewChat,
  onDeriveConversation,
  onRename,
  onDelete,
  onTogglePin,
  onOpenView,
  settingsMode,
  onExitSettings,
  width,
  onResize,
  onResizeStart,
  onResizeEnd,
}: SidebarProps) {
  const confirm = useConfirm();
  const { t } = useTranslation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [conversationMenu, setConversationMenu] = useState<{
    conv: ConversationMeta;
    x: number;
    y: number;
  } | null>(null);

  const derivationActions = getActions("session").filter((a) =>
    isAgentEnabled(a.id),
  );

  useEffect(() => {
    if (!conversationMenu) return;
    function close() {
      setConversationMenu(null);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [conversationMenu]);

  // Right-click: open the derivation menu at the cursor (rename/delete stay on
  // the inline buttons, so they're not duplicated here).
  function openConversationMenu(e: ReactMouseEvent, c: ConversationMeta) {
    if (c.kind !== "practice" || derivationActions.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    setConversationMenu({
      conv: c,
      x: Math.max(8, Math.min(e.clientX, window.innerWidth - 276)),
      y: Math.max(8, Math.min(e.clientY, window.innerHeight - 320)),
    });
  }

  function startEdit(c: ConversationMeta) {
    setEditingId(c.id);
    setDraft(c.title);
  }

  function commitEdit() {
    if (editingId) {
      const t = draft.trim();
      if (t) onRename(editingId, t);
    }
    setEditingId(null);
  }

  function startResize(e: ReactPointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;
    let frame = 0;
    let nextWidth = startWidth;

    function flushResize() {
      frame = 0;
      onResize(nextWidth);
    }

    function onMove(ev: PointerEvent) {
      nextWidth = startWidth + ev.clientX - startX;
      if (!frame) frame = requestAnimationFrame(flushResize);
    }

    function finishResize() {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
        onResize(nextWidth);
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      onResizeEnd?.();
    }

    onResizeStart?.();
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("pointercancel", finishResize);
  }

  // A row in the settings sub-menu: same .codex-sidebar-action style as the
  // "New chat" / "Settings" entries, with the selected state driven by data-active.
  const renderSettingsItem = (v: MainView, icon: ReactNode, label: string) => (
    <button
      key={v}
      type="button"
      className="codex-sidebar-action"
      data-active={view === v}
      onClick={() => onOpenView(v)}
    >
      <span className="codex-sidebar-leading-icon">{icon}</span>
      <span>{label}</span>
    </button>
  );

  return (
    <aside className="codex-sidebar" tabIndex={-1}>
      <div className="codex-sidebar-content">
        <div
          className="codex-sidebar-track"
          data-mode={settingsMode ? "settings" : "main"}
        >
          {/* Pane 1: conversation inbox. Slides out and goes inert when
              drilled into settings. */}
          <div className="codex-sidebar-pane" inert={settingsMode || undefined}>
            <div className="codex-sidebar-actions">
              <button
                type="button"
                className="codex-sidebar-action group"
                data-active={newChatActive}
                onClick={onNewChat}
                title={t("sidebar.newChatTooltip", {
                  shortcut: actionShortcutLabel("new-chat"),
                })}
                aria-keyshortcuts={actionAriaKeyshortcuts("new-chat")}
              >
                <span className="codex-sidebar-leading-icon">
                  <SquarePenIcon className="size-4" />
                </span>
                <span>{t("sidebar.newChat")}</span>
                <kbd className="ml-auto rounded border border-border/60 bg-muted px-1.5 py-0.5 font-sans text-ui-caption text-ui-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  {actionShortcutLabel("new-chat")}
                </kbd>
              </button>
              <button
                type="button"
                className="codex-sidebar-action"
                data-active={view === "learning-gallery"}
                onClick={() => onOpenView("learning-gallery")}
                title={t("sidebar.customLearningTooltip")}
              >
                <span className="codex-sidebar-leading-icon">
                  <BookOpenCheckIcon className="size-4" />
                </span>
                <span>{t("sidebar.customLearning")}</span>
              </button>
              <button
                type="button"
                className="codex-sidebar-action"
                data-active={view === "listening"}
                onClick={() => onOpenView("listening")}
                title={t("sidebar.listeningTooltip")}
              >
                <span className="codex-sidebar-leading-icon">
                  <HeadphonesIcon className="size-4" />
                </span>
                <span>{t("sidebar.listening")}</span>
              </button>
              <button
                type="button"
                className="codex-sidebar-action"
                data-active={view === "dictation-review"}
                onClick={() => onOpenView("dictation-review")}
                title={t("sidebar.dictationReviewTooltip")}
              >
                <span className="codex-sidebar-leading-icon">
                  <PencilLineIcon className="size-4" />
                </span>
                <span>{t("sidebar.dictationReview")}</span>
              </button>
            </div>

            <nav className="codex-sidebar-scroll">
              {groupConversations(conversations).map((group) => (
                <div key={group.key}>
                  <div className="codex-section-label">
                    {t(`sidebar.group.${group.key}`)}
                  </div>
                  {group.items.map((c) => {
                    const active = view === "chat" && c.id === activeId;
                    if (editingId === c.id) {
                      return (
                        <input
                          key={c.id}
                          className="codex-sidebar-edit"
                          value={draft}
                          aria-label={t("common.rename")}
                          // biome-ignore lint/a11y/noAutofocus: user-triggered inline rename — focus the field as it opens
                          autoFocus
                          onChange={(e) => setDraft(e.target.value)}
                          onBlur={commitEdit}
                          onKeyDown={(e) => {
                            // Let the IME consume Enter/Escape while composing (a CJK
                            // user confirming/cancelling a candidate must not commit
                            // or abort the rename mid-composition).
                            if (e.nativeEvent.isComposing) return;
                            if (e.key === "Enter") commitEdit();
                            if (e.key === "Escape") setEditingId(null);
                          }}
                        />
                      );
                    }
                    return (
                      <EntityRow
                        key={c.id}
                        active={active}
                        icon={conversationTypeIcon(c)}
                        title={c.title}
                        onSelect={() => onSelect(c.id)}
                        onContextMenu={(e) => openConversationMenu(e, c)}
                        onDoubleClick={() => startEdit(c)}
                        actions={
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className="codex-row-action-trigger"
                                aria-label={t("sidebar.moreActions")}
                                title={t("sidebar.moreActions")}
                                onClick={(e) => e.stopPropagation()}
                                onDoubleClick={(e) => e.stopPropagation()}
                                onKeyDown={(e) => e.stopPropagation()}
                              >
                                <MoreHorizontalIcon className="size-3.5" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" sideOffset={4}>
                              <DropdownMenuItem
                                onSelect={() => onTogglePin(c.id, !c.pinned)}
                              >
                                {c.pinned ? (
                                  <PinOffIcon className="size-3.5" />
                                ) : (
                                  <PinIcon className="size-3.5" />
                                )}
                                {c.pinned
                                  ? t("sidebar.unpin")
                                  : t("sidebar.pin")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => startEdit(c)}>
                                <PencilIcon className="size-3.5" />
                                {t("common.rename")}
                              </DropdownMenuItem>
                              {c.kind === "practice" &&
                                derivationActions.length > 0 && (
                                  <DropdownMenuSub>
                                    <DropdownMenuSubTrigger>
                                      <SparklesIcon className="size-3.5" />
                                      {t("sidebar.deriveNewConversation")}
                                    </DropdownMenuSubTrigger>
                                    <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                                      {derivationActions.map((action) => {
                                        const display =
                                          conversationActionDisplay(action, t);
                                        return (
                                          <DropdownMenuItem
                                            key={action.id}
                                            className="items-start"
                                            onSelect={() =>
                                              onDeriveConversation(
                                                c.id,
                                                action.id,
                                              )
                                            }
                                          >
                                            <SparklesIcon className="mt-0.5 size-3.5 text-primary" />
                                            <span className="min-w-0 flex-1">
                                              <span className="block truncate font-medium">
                                                {display.label}
                                              </span>
                                              {display.description && (
                                                <span className="block truncate text-ui-caption text-ui-muted">
                                                  {display.description}
                                                </span>
                                              )}
                                            </span>
                                          </DropdownMenuItem>
                                        );
                                      })}
                                    </DropdownMenuSubContent>
                                  </DropdownMenuSub>
                                )}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                                onSelect={async () => {
                                  if (
                                    await confirm({
                                      title: t(
                                        "sidebar.deleteConversationTitle",
                                        { title: c.title },
                                      ),
                                      description: t(
                                        "sidebar.deleteConversationDescription",
                                      ),
                                    })
                                  ) {
                                    onDelete(c.id);
                                  }
                                }}
                              >
                                <Trash2Icon className="size-3.5" />
                                {t("common.delete")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        }
                      />
                    );
                  })}
                </div>
              ))}
              {conversations.length === 0 && (
                <div className="px-3 py-2 text-ui-body text-[color:var(--codex-sidebar-muted)]">
                  {t("sidebar.noConversations")}
                </div>
              )}
            </nav>

            <div className="codex-sidebar-footer">
              <button
                type="button"
                className="codex-sidebar-action group"
                onClick={() => onOpenView("settings-general")}
                title={t("sidebar.settingsTooltip", {
                  shortcut: actionShortcutLabel("settings"),
                })}
                aria-label={t("sidebar.settings")}
              >
                <span className="codex-sidebar-leading-icon">
                  <SettingsIcon size={17} />
                </span>
                <span>{t("sidebar.settings")}</span>
                <ChevronRightIcon className="ml-auto size-4 text-ui-muted transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>

          {/* Pane 2: settings sub-menu. Slides out and goes inert when
              drilled back out. */}
          <div
            className="codex-sidebar-pane"
            inert={!settingsMode || undefined}
          >
            <nav className="codex-sidebar-scroll">
              <div className="codex-section-label">
                {t("sidebar.sectionSettings")}
              </div>
              {renderSettingsItem(
                "settings-general",
                <SlidersHorizontalIcon className="size-4" />,
                t("sidebar.general"),
              )}
              {renderSettingsItem(
                "settings-customize",
                <SparklesIcon className="size-4" />,
                t("sidebar.customization"),
              )}
              {renderSettingsItem(
                "settings-personas",
                <UsersRoundIcon className="size-4" />,
                t("sidebar.personas"),
              )}
              {renderSettingsItem(
                "settings-llm",
                <BotIcon className="size-4" />,
                t("sidebar.llmProviders"),
              )}
              {renderSettingsItem(
                "settings-stt",
                <MicIcon className="size-4" />,
                t("sidebar.sttProviders"),
              )}
              {renderSettingsItem(
                "settings-tts",
                <Volume2Icon className="size-4" />,
                t("sidebar.ttsProviders"),
              )}
              {renderSettingsItem(
                "settings-commands",
                <SquareSlashIcon className="size-4" />,
                t("sidebar.slashCommands"),
              )}

              <div className="codex-section-label">
                {t("sidebar.sectionProfileDatabase")}
              </div>
              {renderSettingsItem(
                "mastery",
                <ListChecksIcon className="size-4" />,
                t("sidebar.data"),
              )}
              {renderSettingsItem(
                "agents",
                <BlocksIcon className="size-4" />,
                t("sidebar.capabilities"),
              )}
              {renderSettingsItem(
                "settings-logs",
                <ScrollTextIcon className="size-4" />,
                t("sidebar.logs"),
              )}
              {renderSettingsItem(
                "profile",
                <UserRoundIcon className="size-4" />,
                t("sidebar.profile"),
              )}
              {renderSettingsItem(
                "about",
                <InfoIcon className="size-4" />,
                t("sidebar.about"),
              )}
            </nav>

            <div className="codex-sidebar-footer">
              <button
                type="button"
                className="codex-sidebar-action group"
                onClick={onExitSettings}
                aria-label={t("sidebar.back")}
              >
                <span className="codex-sidebar-leading-icon">
                  <ArrowLeftIcon className="size-4 text-ui-muted transition-transform group-hover:-translate-x-0.5" />
                </span>
                <span>{t("sidebar.back")}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div
        className="codex-sidebar-resizer"
        onPointerDown={startResize}
        title={t("sidebar.resizeTooltip")}
      />

      {conversationMenu && (
        <div
          className="fixed z-[100] flex min-w-64 flex-col overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-minimal"
          style={{
            left: conversationMenu.x,
            top: conversationMenu.y,
            maxHeight: `${Math.min(420, Math.max(160, window.innerHeight - conversationMenu.y - 16))}px`,
          }}
          role="menu"
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="flex shrink-0 items-center gap-2 px-2 py-1.5 text-ui-caption font-medium text-ui-muted">
            <SparklesIcon size={13} />
            {t("sidebar.deriveMenuTitle")}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {derivationActions.map((action) => {
              const display = conversationActionDisplay(action, t);
              return (
                <button
                  key={action.id}
                  type="button"
                  role="menuitem"
                  className="flex w-full items-start gap-2.5 rounded-sm px-2 py-1.5 text-left text-ui-body outline-none hover:bg-accent hover:text-accent-foreground"
                  onClick={() => {
                    onDeriveConversation(conversationMenu.conv.id, action.id);
                    setConversationMenu(null);
                  }}
                >
                  <SparklesIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {display.label}
                    </span>
                    {display.description && (
                      <span className="block truncate text-ui-caption text-ui-muted">
                        {display.description}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}
