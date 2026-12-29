import {
  ArrowLeftIcon,
  BlocksIcon,
  BookOpenCheckIcon,
  BotIcon,
  ChevronRightIcon,
  HardDriveIcon,
  HeadphonesIcon,
  InfoIcon,
  KeyboardIcon,
  LanguagesIcon,
  LayersIcon,
  ListChecksIcon,
  type LucideIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  NotebookTextIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  ScrollTextIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
  TargetIcon,
  Trash2Icon,
  UserRoundIcon,
  Volume2Icon,
  ZapIcon,
} from "lucide-react";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useState,
} from "react";
import { type Locale, type MessageKey, staticT, useTranslation } from "@/i18n";
import { actionAriaKeyshortcuts, actionShortcutLabel } from "@/lib/app-actions";
import { SIDEBAR_DEFAULT, SIDEBAR_MIN } from "@/lib/detail-layout";
import { type ConversationMeta, conversationType } from "../db/conversations";
import { useConfirm } from "./confirm";
import { EntityRow, EntitySection } from "./EntityRow";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

/** The settings menu, in order. `also` is a second page reached from inside the first. */
export const SETTINGS_PAGES: {
  view: MainView;
  also?: MainView;
  icon: LucideIcon;
  label: MessageKey;
}[] = [
  {
    view: "settings-general",
    icon: LanguagesIcon,
    label: "settingsNav.learning",
  },
  {
    view: "settings-appearance",
    icon: MessageSquareIcon,
    label: "settingsNav.appearance",
  },
  { view: "settings-llm", icon: BotIcon, label: "settingsNav.models" },
  {
    view: "settings-tts",
    also: "settings-stt",
    icon: Volume2Icon,
    label: "settingsNav.voice",
  },
  { view: "settings-data", icon: HardDriveIcon, label: "settingsNav.data" },
  {
    view: "settings-shortcuts",
    also: "settings-commands",
    icon: KeyboardIcon,
    label: "settingsNav.shortcuts",
  },
  { view: "profile", icon: UserRoundIcon, label: "viewTitles.profile" },
  { view: "agents", icon: BlocksIcon, label: "viewTitles.agents" },
  {
    view: "settings-logs",
    icon: ScrollTextIcon,
    label: "settingsNav.diagnostics",
  },
  { view: "about", icon: InfoIcon, label: "sidebar.about" },
];

export type MainView =
  | "chat"
  | "profile"
  | "mastery"
  | "learning"
  | "learning-gallery"
  | "book"
  | "listening"
  | "dictation-review"
  | "about"
  | "agents"
  | "settings-logs"
  | "settings-general"
  | "settings-appearance"
  | "settings-data"
  | "settings-shortcuts"
  | "settings-llm"
  | "settings-stt"
  | "settings-tts"
  | "settings-commands";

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
export function conversationTypeIcon(c: ConversationMeta): ReactNode {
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
  onSearch: () => void;
  hidden: boolean;
  overlay: boolean;
  maxWidth: number;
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
  onSearch,
  hidden,
  overlay,
  maxWidth,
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
  const [reviewCollapsed, setReviewCollapsed] = useState(false);
  useEffect(() => {
    if (["book", "listening", "dictation-review", "mastery"].includes(view))
      setReviewCollapsed(false);
  }, [view]);
  const [draft, setDraft] = useState("");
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
  return (
    <aside
      id="workspace-sidebar"
      className="codex-sidebar"
      inert={hidden || undefined}
      tabIndex={-1}
    >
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
                data-active={newChatActive && view === "chat"}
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
                <kbd>{actionShortcutLabel("new-chat")}</kbd>
              </button>
              <button
                type="button"
                className="codex-sidebar-action group"
                onClick={onSearch}
                aria-keyshortcuts={actionAriaKeyshortcuts("command-palette")}
              >
                <span className="codex-sidebar-leading-icon">
                  <SearchIcon size={16} />
                </span>
                <span>{t("app.search")}</span>
                <kbd>{actionShortcutLabel("command-palette")}</kbd>
              </button>
              <div className="workspace-nav-rule" />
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
              <EntitySection
                icon={<LayersIcon size={16} />}
                label={t("sidebar.review")}
                collapsed={reviewCollapsed}
                onToggle={() => setReviewCollapsed((value) => !value)}
              >
                <button
                  type="button"
                  className="codex-sidebar-action"
                  data-active={view === "book"}
                  onClick={() => onOpenView("book")}
                >
                  <span className="codex-sidebar-leading-icon">
                    <NotebookTextIcon className="size-4" />
                  </span>
                  <span>{t("book.title")}</span>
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
                    <PencilIcon className="size-4" />
                  </span>
                  <span>{t("sidebar.dictationReview")}</span>
                </button>
                <button
                  type="button"
                  className="codex-sidebar-action"
                  data-active={view === "mastery"}
                  onClick={() => onOpenView("mastery")}
                >
                  <span className="codex-sidebar-leading-icon">
                    <ListChecksIcon className="size-4" />
                  </span>
                  <span>{t("viewTitles.mastery")}</span>
                </button>
              </EntitySection>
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
                        tooltip={c.title}
                        meta={
                          <time dateTime={new Date(c.updatedAt).toISOString()}>
                            {new Date(c.updatedAt).toLocaleString(
                              document.documentElement.lang,
                              group.key === "today"
                                ? {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                    hourCycle: "h23",
                                  }
                                : { month: "short", day: "numeric" },
                            )}
                          </time>
                        }
                        title={c.title}
                        onSelect={() => onSelect(c.id)}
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
              <div className="codex-section-label">{t("sidebar.settings")}</div>
              {SETTINGS_PAGES.map(({ view: v, also, icon: Icon, label }) => (
                <button
                  key={v}
                  type="button"
                  className="codex-sidebar-action"
                  data-active={view === v || view === also}
                  onClick={() => onOpenView(v)}
                >
                  <span className="codex-sidebar-leading-icon">
                    <Icon className="size-4" />
                  </span>
                  <span>{t(label)}</span>
                </button>
              ))}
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

      {!overlay && (
        // biome-ignore lint/a11y/useSemanticElements: adjustable window splitter with keyboard and range semantics
        <div
          className="codex-sidebar-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label={t("sidebar.resizeTooltip")}
          aria-valuemin={SIDEBAR_MIN}
          aria-valuenow={width}
          aria-valuemax={maxWidth}
          tabIndex={0}
          onPointerDown={startResize}
          onDoubleClick={() => onResize(SIDEBAR_DEFAULT)}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 32 : 16;
            switch (event.key) {
              case "ArrowLeft":
                onResize(width - step);
                break;
              case "ArrowRight":
                onResize(width + step);
                break;
              case "Home":
                onResize(SIDEBAR_MIN);
                break;
              case "End":
                onResize(maxWidth);
                break;
              default:
                return;
            }
            event.preventDefault();
          }}
          title={t("sidebar.resizeTooltip")}
        />
      )}
    </aside>
  );
}
