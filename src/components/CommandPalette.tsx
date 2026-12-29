import {
  BookOpenCheckIcon,
  HeadphonesIcon,
  ListChecksIcon,
  type LucideIcon,
  NotebookTextIcon,
  PencilIcon,
  SearchIcon,
  SquarePenIcon,
} from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type Locale,
  type MessageKey,
  type TFunction,
  useTranslation,
} from "@/i18n";
import { actionShortcutLabel } from "@/lib/app-actions";
import { useModalFocus } from "@/lib/modal-focus";
import type { ConversationMeta } from "../db/conversations";
import type { LearningAgentMeta } from "../db/learning-agents";
import { type Scene, scenes } from "../drills/scenes";
import type { DrillSummary } from "../drills/types";
import { DrillIcon } from "./drill-icons";
import { lessonDisplay } from "./lesson-display";
import {
  conversationTypeIcon,
  formatRelativeTime,
  type MainView,
  SETTINGS_PAGES,
} from "./Sidebar";

// Places worth jumping to that aren't settings pages.
const PLACES: { view: MainView; icon: LucideIcon; label: MessageKey }[] = [
  {
    view: "learning-gallery",
    icon: BookOpenCheckIcon,
    label: "viewTitles.customLearning",
  },
  { view: "book", icon: NotebookTextIcon, label: "book.title" },
  { view: "listening", icon: HeadphonesIcon, label: "viewTitles.listening" },
  {
    view: "dictation-review",
    icon: PencilIcon,
    label: "viewTitles.dictationReview",
  },
  { view: "mastery", icon: ListChecksIcon, label: "viewTitles.mastery" },
];

// What the palette can open: a new chat, a past conversation, a practice
// (drill, lesson or scene), or a page.
type PaletteItem =
  | { kind: "new-chat" }
  | { kind: "mode"; drill: DrillSummary }
  | { kind: "start-agent"; agent: LearningAgentMeta }
  | { kind: "scene"; scene: Scene }
  | { kind: "place"; view: MainView; icon: LucideIcon; label: MessageKey }
  | { kind: "conversation"; conv: ConversationMeta };

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  conversations: ConversationMeta[];
  learningAgents: LearningAgentMeta[];
  /** Training modes (drills): built-ins + custom, already localized for display. */
  drills: DrillSummary[];
  onSelectConversation: (id: string) => void;
  onStartLearningAgent: (agentId: string) => void;
  onNewChat: () => void;
  onStartDrill: (drill: DrillSummary) => void;
  /** Show the scene's preview; nothing starts yet. */
  onOpenScene: (scene: Scene) => void;
  onOpenView: (view: MainView) => void;
}

function keyFor(item: PaletteItem): string {
  if (item.kind === "new-chat") return "new-chat";
  if (item.kind === "mode") return `mode:${item.drill.id}`;
  if (item.kind === "start-agent") return `agent:${item.agent.id}`;
  if (item.kind === "scene") return `scene:${item.scene.id}`;
  if (item.kind === "place") return `place:${item.view}`;
  return `conv:${item.conv.id}`;
}

// ⌘K: with no query, a new chat, the last few conversations and the pages.
// With one, conversations by title, then practice, then pages. Message and
// sentence text isn't searched. Esc / backdrop closes; ↑↓ select, ↵ confirm.
export function CommandPalette({
  open,
  onClose,
  conversations,
  learningAgents,
  drills,
  onSelectConversation,
  onStartLearningAgent,
  onNewChat,
  onStartDrill,
  onOpenScene,
  onOpenView,
}: CommandPaletteProps) {
  const { t, locale } = useTranslation();
  const lang = locale.startsWith("zh") ? "zh" : "en";
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const optionBaseId = useId();
  useModalFocus({
    open,
    dialogRef,
    initialFocusRef: inputRef,
    onClose,
  });

  // Reset the query and selection each time it opens.
  useEffect(() => {
    if (open) {
      setQuery("");
      setSelected(0);
    }
  }, [open]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = (...texts: string[]) =>
      texts.some((text) => text.toLowerCase().includes(q));
    const result: { label: string | null; items: PaletteItem[] }[] = !q
      ? [
          { label: null, items: [{ kind: "new-chat" }] },
          {
            label: t("commandPalette.recentConversations"),
            items: [...conversations]
              .sort((a, b) => b.updatedAt - a.updatedAt)
              .slice(0, 6)
              .map((conv) => ({ kind: "conversation", conv })),
          },
          {
            label: t("commandPalette.go"),
            items: PLACES.map((p) => ({ kind: "place", ...p })),
          },
        ]
      : [
          {
            label: t("commandPalette.conversations"),
            items: conversations
              .filter((conv) => hit(conv.title))
              .map((conv) => ({ kind: "conversation", conv })),
          },
          {
            label: t("commandPalette.practice"),
            items: [
              ...drills
                .filter((d) => hit(d.name, d.description))
                .map((drill): PaletteItem => ({ kind: "mode", drill })),
              // Built-in lessons store English seed text; search what is shown.
              ...learningAgents
                .map((agent) => {
                  const { name, description } = lessonDisplay(agent, t);
                  return { ...agent, name, description };
                })
                .filter((a) => hit(a.name, a.description))
                .map((agent): PaletteItem => ({ kind: "start-agent", agent })),
              ...scenes
                .filter((s) => hit(s.title[lang], s.goal[lang]))
                .map((scene): PaletteItem => ({ kind: "scene", scene })),
            ],
          },
          {
            label: t("commandPalette.go"),
            items: [
              ...PLACES,
              ...SETTINGS_PAGES.map(({ view, icon, label }) => ({
                view,
                icon,
                label,
              })),
            ]
              .filter((p) => hit(t(p.label)))
              .map((p): PaletteItem => ({ kind: "place", ...p })),
          },
        ];
    return result.filter((group) => group.items.length > 0);
  }, [query, learningAgents, drills, conversations, t, lang]);

  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  // After the query changes the selection may be out of range — clamp to 0.
  useEffect(() => {
    setSelected((s) => (s < flat.length ? s : 0));
  }, [flat.length]);

  // Keep the selected row in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll into view whenever the selection changes; `selected` isn't referenced directly
  useEffect(() => {
    listRef.current
      ?.querySelector('[data-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  if (!open) return null;

  function activate(item: PaletteItem) {
    if (item.kind === "new-chat") onNewChat();
    else if (item.kind === "mode") onStartDrill(item.drill);
    else if (item.kind === "start-agent") onStartLearningAgent(item.agent.id);
    else if (item.kind === "scene") onOpenScene(item.scene);
    else if (item.kind === "place") onOpenView(item.view);
    else onSelectConversation(item.conv.id);
    onClose();
  }

  function onKeyDown(e: ReactKeyboardEvent) {
    // Don't intercept navigation/activation keys while an IME is composing —
    // arrows move through candidates and Enter confirms one; only act once the
    // composition has committed (search-by-Chinese must not fire on candidate Enter).
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((s) => (flat.length ? (s + 1) % flat.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((s) =>
        flat.length ? (s - 1 + flat.length) % flat.length : 0,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = flat[selected];
      if (item) activate(item);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  }

  let flatIndex = -1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("commandPalette.ariaLabel")}
      data-modal-overlay
      className="workspace-search fixed inset-0 z-[200] flex items-start justify-center bg-black/25 p-4 pt-[12vh]"
      onMouseDown={onClose}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only stops propagation to the backdrop-close handler; not an interactive control */}
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border bg-card shadow-modal-small"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b px-3">
          <SearchIcon className="size-4 shrink-0 text-ui-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t("commandPalette.searchPlaceholder")}
            spellCheck={false}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={
              flat.length > 0 ? `${optionBaseId}-${selected}` : undefined
            }
            className="h-12 flex-1 bg-transparent text-ui-body outline-none placeholder:text-muted-foreground"
          />
        </div>

        <div
          ref={listRef}
          id={listId}
          role="listbox"
          className="min-h-0 flex-1 overflow-y-auto py-1"
        >
          {flat.length === 0 && (
            <div className="px-3 py-6 text-center text-ui-body text-ui-muted">
              {t("commandPalette.noResults")}
            </div>
          )}
          {groups.map((group) => (
            <div key={group.label ?? "__default"}>
              {group.label && (
                <div className="px-3.5 pt-2.5 pb-1 text-ui-caption font-medium text-ui-muted">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                flatIndex += 1;
                const idx = flatIndex;
                const isSelected = idx === selected;
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard navigation is handled entirely by the input (activedescendant pattern)
                  // biome-ignore lint/a11y/useFocusableInteractive: options aren't individually focused; focus stays in the input
                  <div
                    id={`${optionBaseId}-${idx}`}
                    key={keyFor(item)}
                    role="option"
                    aria-selected={isSelected}
                    data-selected={isSelected}
                    className="mx-1 flex items-center gap-2.5 rounded-md px-2.5 py-2 text-ui-body data-[selected=true]:bg-accent"
                    onMouseMove={() => setSelected(idx)}
                    onClick={() => activate(item)}
                  >
                    <PaletteRow item={item} t={t} locale={locale} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PaletteRow({
  item,
  t,
  locale,
}: {
  item: PaletteItem;
  t: TFunction;
  locale: Locale;
}) {
  if (item.kind === "new-chat") {
    return (
      <>
        <SquarePenIcon className="size-4 shrink-0 text-ui-muted" />
        <span className="min-w-0 flex-1 truncate">
          {t("commandPalette.newChat")}
        </span>
        <kbd className="rounded border border-border/60 bg-muted px-1.5 py-0.5 font-sans text-ui-caption text-ui-muted">
          {actionShortcutLabel("new-chat")}
        </kbd>
      </>
    );
  }
  if (item.kind === "mode") {
    return (
      <>
        <DrillIcon
          name={item.drill.icon}
          className="size-4 shrink-0 text-ui-muted"
        />
        <span className="min-w-0 flex-1 truncate">{item.drill.name}</span>
      </>
    );
  }
  if (item.kind === "start-agent" || item.kind === "place") {
    const Icon = item.kind === "place" ? item.icon : BookOpenCheckIcon;
    return (
      <>
        <Icon className="size-4 shrink-0 text-ui-muted" />
        <span className="min-w-0 flex-1 truncate">
          {item.kind === "place" ? t(item.label) : item.agent.name}
        </span>
      </>
    );
  }
  if (item.kind === "scene") {
    const lang = locale.startsWith("zh") ? "zh" : "en";
    return (
      <>
        <span className="w-4 shrink-0 text-center" aria-hidden>
          {item.scene.emoji}
        </span>
        <span className="shrink-0">{item.scene.title[lang]}</span>
        <span className="min-w-0 flex-1 truncate text-ui-caption text-ui-muted">
          {item.scene.goal[lang]}
        </span>
      </>
    );
  }
  return (
    <>
      <span className="flex w-4 shrink-0 justify-center text-ui-muted">
        {conversationTypeIcon(item.conv)}
      </span>
      <span className="min-w-0 flex-1 truncate">{item.conv.title}</span>
      <span className="shrink-0 text-ui-caption text-ui-muted">
        {formatRelativeTime(item.conv.updatedAt, locale)}
      </span>
    </>
  );
}
