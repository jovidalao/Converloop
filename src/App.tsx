import {
  getCurrentWindow,
  LogicalSize,
  PhysicalPosition,
  type PhysicalSize,
} from "@tauri-apps/api/window";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  GraduationCapIcon,
  Maximize2Icon,
  Minimize2Icon,
  PanelLeftIcon,
  PanelRightIcon,
  SearchIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { AboutView } from "./components/AboutView";
import { AgentLibraryView } from "./components/AgentLibraryView";
import { ChatView } from "./components/ChatView";
import { CoachPanel } from "./components/CoachPanel";
import { CommandPalette } from "./components/CommandPalette";
import { ConversationReplayView } from "./components/ConversationReplayView";
import { CustomLearningView } from "./components/CustomLearningView";
import { DictationReviewView } from "./components/DictationReviewView";
import { KeyboardShortcutsDialog } from "./components/KeyboardShortcutsDialog";
import { LearningAgentsView } from "./components/LearningAgentsView";
import { ListeningView } from "./components/ListeningView";
import { LogsView } from "./components/LogsView";
import { lessonDisplay } from "./components/lesson-display";
import { MasteryView } from "./components/MasteryView";
import { OnboardingWizard } from "./components/OnboardingWizard";
import { ProfileView } from "./components/ProfileView";
import { SettingsView } from "./components/SettingsView";
import { type MainView, Sidebar } from "./components/Sidebar";
import { Button } from "./components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./components/ui/tooltip";
import { WindowControls } from "./components/WindowControls";
import { pruneAgentJobs } from "./db/agent-jobs";
import { getAppState, setAppState } from "./db/app-state";
import {
  type ConversationMeta,
  clearActiveConversationId,
  createConversation,
  createDrillConversation,
  deleteConversation,
  ensureActiveConversation,
  listConversations,
  renameConversation,
  setActiveConversationId,
  setConversationPinned,
  titleFromInput,
} from "./db/conversations";
import {
  ensureBuiltInLearningAgents,
  type LearningAgentMeta,
  listLearningAgents,
} from "./db/learning-agents";
import type { ChatTurn } from "./db/turns";
import { drillSummary, ensureBuiltInDrills, listDrills } from "./drills/store";
import type { DrillParams, DrillSummary } from "./drills/types";
import { useTranslation } from "./i18n";
import {
  actionShortcutLabel,
  matchesActionShortcut,
  useKeybindings,
} from "./lib/app-actions";
import {
  COACH_PANEL_MAX_WIDTH,
  COACH_PANEL_MIN_WIDTH,
  resolveCoachPanelLayout,
} from "./lib/coach-layout";
import type { MasteryLessonTarget } from "./lib/mastery-lesson";
import { isWindows } from "./lib/platform";
import { withViewTransition } from "./lib/view-transition";
import { flushMaintainerSoon } from "./profile/maintainer-runner";
import { enforceLearningOnlyMemory } from "./profile/privacy-migration";
import { reloadCustomRuntimeAgents } from "./runtime";

const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 420;
const COACH_MIN = COACH_PANEL_MIN_WIDTH;
const COACH_MAX = COACH_PANEL_MAX_WIDTH;

// Small-window mode: the compact OS window size, plus the relaxed min size it
// needs (the configured 720×520 min would otherwise clamp the shrink). Restored
// to FULL_MIN_* on exit.
const COMPACT_W = 420;
const COMPACT_H = 600;
const COMPACT_MIN_W = 360;
const COMPACT_MIN_H = 480;
const FULL_MIN_W = 720;
const FULL_MIN_H = 520;

type AppLocation = {
  view: MainView;
  activeId: string;
};

type DraftKind = "chat" | "drill" | "learning_agent";

// app_state flag: set after the first-run wizard finishes (or is skipped, or
// the app starts with existing data). Travels with backups like other markers.
const ONBOARDING_DONE_KEY = "lang-agent.onboardingDone";

function sameLocation(a: AppLocation, b: AppLocation): boolean {
  return a.view === b.view && a.activeId === b.activeId;
}

// Views inside the settings sub-menu (the three settings pages + three profile
// database pages). Entering these drills the sidebar into the settings panel;
// "Create lesson" lives under the main sidebar's custom-learning group and is
// not treated as a settings view.
const SETTINGS_VIEWS: ReadonlySet<MainView> = new Set<MainView>([
  "settings-general",
  "settings-llm",
  "settings-stt",
  "settings-tts",
  "settings-commands",
  "about",
  "mastery",
  "agents",
  "settings-logs",
  "profile",
]);

function isSettingsView(view: MainView): boolean {
  return SETTINGS_VIEWS.has(view);
}

async function runStartupStep<T>(
  label: string,
  operation: () => Promise<T>,
): Promise<T> {
  let timeout = 0;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(() => {
          reject(new Error(`Startup timed out while ${label}.`));
        }, 12_000);
      }),
    ]);
  } finally {
    window.clearTimeout(timeout);
  }
}

// Drizzle and the Tauri SQL plugin wrap the real failure (failed migration, missing
// column, locked file…) in `cause`; show the whole chain so a pasted report is actionable.
function formatStartupError(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  while (current instanceof Error) {
    parts.push(current.message);
    current = (current as { cause?: unknown }).cause;
  }
  if (parts.length === 0) parts.push(String(error));
  return parts.join("\n\nCaused by:\n");
}

function App() {
  const { t, locale } = useTranslation();
  // Subscribe so topbar/sidebar shortcut labels refresh when a chord is remapped.
  useKeybindings();
  const [conversations, setConversations] = useState<ConversationMeta[]>([]);
  const [learningAgents, setLearningAgents] = useState<LearningAgentMeta[]>([]);
  // Training modes (drills) from the training center: built-ins + custom, localized for display.
  const [drills, setDrills] = useState<DrillSummary[]>([]);
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [startupAttempt, setStartupAttempt] = useState(0);
  const [draftId, setDraftId] = useState(() => crypto.randomUUID());
  // Which kind of draft the current draftId is: a blank chat, a drill start page, or a lesson start page.
  const [draftKind, setDraftKind] = useState<DraftKind>("chat");
  // The drill behind a "drill" draft (null otherwise).
  const [draftDrill, setDraftDrill] = useState<DrillSummary | null>(null);
  const [draftLearningAgentId, setDraftLearningAgentId] = useState<
    string | null
  >(null);
  const [draftMasteryLesson, setDraftMasteryLesson] =
    useState<MasteryLessonTarget | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [view, setView] = useState<MainView>("chat");
  const [collapsed, setCollapsed] = useState(false);
  const [coachOpen, setCoachOpen] = useState(
    () => localStorage.getItem("coachOpen") !== "false",
  );
  const [smallWindow, setSmallWindow] = useState(
    () => localStorage.getItem("smallWindow") === "true",
  );
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const prevWindowSizeRef = useRef<PhysicalSize | null>(null);
  const [coachTurns, setCoachTurns] = useState<ChatTurn[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [pendingEditInput, setPendingEditInput] = useState<{
    conversationId: string;
    text: string;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const [resizingCoach, setResizingCoach] = useState(false);
  const [backStack, setBackStack] = useState<AppLocation[]>([]);
  const [forwardStack, setForwardStack] = useState<AppLocation[]>([]);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(localStorage.getItem("sidebarWidth"));
    return saved >= SIDEBAR_MIN && saved <= SIDEBAR_MAX ? saved : 248;
  });
  const [coachWidth, setCoachWidth] = useState(() => {
    const saved = Number(localStorage.getItem("coachWidth"));
    return saved >= COACH_MIN && saved <= COACH_MAX ? saved : 360;
  });

  useEffect(() => {
    localStorage.setItem("sidebarWidth", String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    localStorage.setItem("coachWidth", String(coachWidth));
  }, [coachWidth]);

  useEffect(() => {
    localStorage.setItem("coachOpen", String(coachOpen));
  }, [coachOpen]);

  useEffect(() => {
    let frame = 0;
    function onResize() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setViewportWidth(window.innerWidth);
      });
    }
    window.addEventListener("resize", onResize);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  const activeConversation = activeId
    ? conversations.find((c) => c.id === activeId)
    : undefined;
  const draftActive = view === "chat" && activeId === draftId;
  // Small-window mode always shows the chat, regardless of the underlying view,
  // so the draft check can't rely on view === "chat".
  const chatIsDraft = smallWindow ? activeId === draftId : draftActive;
  const activeDraftLearningAgent =
    chatIsDraft && draftKind === "learning_agent" && draftLearningAgentId
      ? (learningAgents.find((a) => a.id === draftLearningAgentId) ?? null)
      : null;
  const currentChatKind =
    activeConversation?.kind ??
    (chatIsDraft && draftKind === "learning_agent"
      ? "learning_agent"
      : "practice");
  // The coach panel only appears in regular practice conversations (lessons
  // give feedback inline, without structured correction). It's hidden entirely
  // in small-window mode.
  const coachEligible = view === "chat" && currentChatKind === "practice";
  const coachLayout = resolveCoachPanelLayout({
    viewportWidth,
    sidebarCollapsed: collapsed,
    sidebarWidth,
    coachOpen,
    coachWidth,
    coachEligible,
    smallWindow,
  });
  const coachVisible = coachLayout.visible;
  const sidebarCollapsedForLayout = coachLayout.sidebarCollapsed;
  const coachWidthForLayout = coachLayout.coachWidth;
  const coachToggleShortcut = actionShortcutLabel("toggle-coach-panel");

  useEffect(() => {
    if (!coachLayout.visible) return;
    if (coachLayout.sidebarCollapsed && !collapsed) setCollapsed(true);
    if (coachLayout.coachWidth !== coachWidth) {
      setCoachWidth(coachLayout.coachWidth);
    }
  }, [
    coachLayout.visible,
    coachLayout.sidebarCollapsed,
    coachLayout.coachWidth,
    collapsed,
    coachWidth,
  ]);

  // Small-window mode shrinks the real OS window to a compact chat panel and
  // restores the previous size on exit. The configured min size (720×520) must
  // be relaxed before the shrink, or setSize would be clamped to it.
  useEffect(() => {
    localStorage.setItem("smallWindow", String(smallWindow));
    if (!("__TAURI_INTERNALS__" in window)) return;
    const win = getCurrentWindow();
    let cancelled = false;
    void (async () => {
      if (smallWindow) {
        if (!prevWindowSizeRef.current) {
          prevWindowSizeRef.current = await win.innerSize();
        }
        const pos = await win.outerPosition();
        const size = await win.outerSize();
        const cx = pos.x + size.width / 2;
        const cy = pos.y + size.height / 2;
        await win.setMinSize(new LogicalSize(COMPACT_MIN_W, COMPACT_MIN_H));
        if (!cancelled) {
          await win.setSize(new LogicalSize(COMPACT_W, COMPACT_H));
          const newSize = await win.outerSize();
          await win.setPosition(
            new PhysicalPosition(
              Math.round(cx - newSize.width / 2),
              Math.round(cy - newSize.height / 2),
            ),
          );
        }
      } else {
        const prev = prevWindowSizeRef.current;
        if (prev) {
          const pos = await win.outerPosition();
          const size = await win.outerSize();
          const cx = pos.x + size.width / 2;
          const cy = pos.y + size.height / 2;
          await win.setSize(prev);
          prevWindowSizeRef.current = null;
          const newSize = await win.outerSize();
          await win.setPosition(
            new PhysicalPosition(
              Math.round(cx - newSize.width / 2),
              Math.round(cy - newSize.height / 2),
            ),
          );
        }
        await win.setMinSize(new LogicalSize(FULL_MIN_W, FULL_MIN_H));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [smallWindow]);

  // Top-level lightweight toast (e.g. a derivation failure): auto-dismisses
  // after a few seconds, and can also be closed manually.
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // When switching conversations, clear the previous conversation's leftover
  // per-turn feedback; the new conversation's ChatView re-reports it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: activeId is only a trigger; the effect doesn't read it
  useEffect(() => {
    setCoachTurns([]);
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return;
    flushMaintainerSoon();
  }, [activeId]);

  useEffect(() => {
    function onVisibilityChange() {
      if (document.hidden) flushMaintainerSoon();
    }
    function onBeforeUnload() {
      flushMaintainerSoon();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  const toggleSidebar = useCallback(() => {
    setCollapsed((c) => !c);
  }, []);

  const toggleCoach = useCallback(() => {
    setCoachOpen((c) => !c);
  }, []);

  const openFullCoach = useCallback(() => {
    setSmallWindow(false);
    setCoachOpen(true);
  }, []);

  const toggleSmallWindow = useCallback(() => {
    setSmallWindow((c) => !c);
  }, []);

  const applyLocation = useCallback(
    (loc: AppLocation) => {
      if (isSettingsView(loc.view)) {
        setCollapsed(false);
      }
      if (
        loc.view === "chat" &&
        loc.activeId !== draftId &&
        conversations.some((c) => c.id === loc.activeId)
      ) {
        setActiveConversationId(loc.activeId);
      }
      withViewTransition(() => {
        setActiveId(loc.activeId);
        setView(loc.view);
      });
    },
    [conversations, draftId],
  );

  const navigateTo = useCallback(
    (loc: AppLocation) => {
      if (!activeId) {
        applyLocation(loc);
        return;
      }
      const current = { view, activeId };
      if (sameLocation(current, loc)) return;
      setBackStack((stack) => [...stack, current].slice(-50));
      setForwardStack([]);
      applyLocation(loc);
    },
    [activeId, applyLocation, view],
  );

  const goBack = useCallback(() => {
    if (!activeId) return;
    const current = { view, activeId };
    setBackStack((stack) => {
      const next = stack[stack.length - 1];
      if (!next) return stack;
      setForwardStack((forward) => [...forward, current].slice(-50));
      applyLocation(next);
      return stack.slice(0, -1);
    });
  }, [activeId, applyLocation, view]);

  const goForward = useCallback(() => {
    if (!activeId) return;
    const current = { view, activeId };
    setForwardStack((stack) => {
      const next = stack[stack.length - 1];
      if (!next) return stack;
      setBackStack((back) => [...back, current].slice(-50));
      applyLocation(next);
      return stack.slice(0, -1);
    });
  }, [activeId, applyLocation, view]);

  const openDraftConversation = useCallback(() => {
    const id = crypto.randomUUID();
    setDraftId(id);
    setDraftKind("chat");
    setDraftDrill(null);
    setDraftLearningAgentId(null);
    setDraftMasteryLesson(null);
    navigateTo({ view: "chat", activeId: id });
  }, [navigateTo]);

  // Drill: enter a fresh start page like a new chat — no conversation row is created until the learner
  // commits the start-page params (chip / typed theme / Start), which materializes it via materializeDrillDraft.
  const openDrillDraft = useCallback(
    (drill: DrillSummary) => {
      const id = crypto.randomUUID();
      setDraftId(id);
      setDraftKind("drill");
      setDraftDrill(drill);
      setDraftLearningAgentId(null);
      setDraftMasteryLesson(null);
      navigateTo({ view: "chat", activeId: id });
    },
    [navigateTo],
  );

  // Lesson drafts mirror Rapid Q&A: selecting a lesson opens a frontend-only start page. The conversation row is
  // created only after the learner presses Start.
  const openLearningAgentDraft = useCallback(
    (agentId: string) => {
      const id = crypto.randomUUID();
      setDraftId(id);
      setDraftKind("learning_agent");
      setDraftDrill(null);
      setDraftLearningAgentId(agentId);
      setDraftMasteryLesson(null);
      navigateTo({ view: "chat", activeId: id });
    },
    [navigateTo],
  );

  const openMasteryLessonDraft = useCallback(
    (target: MasteryLessonTarget) => {
      const id = crypto.randomUUID();
      setDraftId(id);
      setDraftKind("chat");
      setDraftDrill(null);
      setDraftLearningAgentId(null);
      setDraftMasteryLesson(target);
      navigateTo({ view: "chat", activeId: id });
    },
    [navigateTo],
  );

  const focusPanel = useCallback(
    (panel: "sidebar" | "chat" | "coach") => {
      if (panel === "sidebar") {
        setCollapsed(false);
        requestAnimationFrame(() => {
          document.querySelector<HTMLElement>(".codex-sidebar")?.focus();
        });
        return;
      }
      if (panel === "chat") {
        if (activeId) navigateTo({ view: "chat", activeId });
        requestAnimationFrame(() => {
          const input = document.querySelector<HTMLTextAreaElement>(
            ".codex-main textarea",
          );
          input?.focus();
        });
        return;
      }
      setCoachOpen(true);
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(".codex-coach")?.focus();
      });
    },
    [activeId, navigateTo],
  );

  // Coach panel's turn index → scroll the chat to that turn. The turn cards are
  // tagged with data-turn-id; both panels are mounted together when the coach is
  // visible, so a DOM lookup is enough (no ref plumbing through ChatView).
  const jumpToTurn = useCallback((turnId: string) => {
    const el = document.querySelector<HTMLElement>(
      `[data-turn-id="${turnId}"]`,
    );
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.dataset.turnJumpHighlight = "true";
    window.setTimeout(() => {
      if (el.dataset.turnJumpHighlight === "true") {
        delete el.dataset.turnJumpHighlight;
      }
    }, 1200);
  }, []);

  // ⌘, settings · ⌘B sidebar · ⌘N new chat · ⌘1/2/3 focus the three panes · ⌘/ shortcuts.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const inField =
        e.target instanceof HTMLElement &&
        !!e.target.closest("input, textarea, select, [contenteditable]");
      if (matchesActionShortcut(e, "settings")) {
        e.preventDefault();
        if (activeId) navigateTo({ view: "settings-general", activeId });
        return;
      }
      if (matchesActionShortcut(e, "command-palette")) {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (matchesActionShortcut(e, "new-chat")) {
        e.preventDefault();
        openDraftConversation();
        return;
      }
      if (matchesActionShortcut(e, "navigate-back") && !inField) {
        e.preventDefault();
        goBack();
        return;
      }
      if (matchesActionShortcut(e, "navigate-forward") && !inField) {
        e.preventDefault();
        goForward();
        return;
      }
      if (matchesActionShortcut(e, "shortcuts")) {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
        return;
      }
      if (matchesActionShortcut(e, "focus-sidebar")) {
        e.preventDefault();
        focusPanel("sidebar");
        return;
      }
      if (matchesActionShortcut(e, "focus-chat")) {
        e.preventDefault();
        focusPanel("chat");
        return;
      }
      if (matchesActionShortcut(e, "focus-coach")) {
        e.preventDefault();
        focusPanel("coach");
        return;
      }
      if (matchesActionShortcut(e, "toggle-coach-panel")) {
        e.preventDefault();
        const chatKind =
          conversations.find((c) => c.id === activeId)?.kind ??
          (activeId === draftId && draftKind === "learning_agent"
            ? "learning_agent"
            : "practice");
        if (view === "chat" && chatKind === "practice" && !smallWindow) {
          toggleCoach();
        }
        return;
      }
      if (matchesActionShortcut(e, "toggle-sidebar") && !inField) {
        e.preventDefault();
        toggleSidebar();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeId,
    navigateTo,
    toggleSidebar,
    toggleCoach,
    openDraftConversation,
    focusPanel,
    goBack,
    goForward,
    conversations,
    draftId,
    draftKind,
    smallWindow,
    view,
  ]);

  const refresh = useCallback(
    () => listConversations().then(setConversations),
    [],
  );

  const refreshLearningAgents = useCallback(async () => {
    await reloadCustomRuntimeAgents();
    setLearningAgents(await listLearningAgents());
  }, []);

  const refreshDrills = useCallback(async () => {
    const records = await listDrills();
    setDrills(records.map((record) => drillSummary(record, locale)));
  }, [locale]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: draftId is only the initial blank chat id, and refreshDrills changes with locale; neither should rerun the full startup selection. Locale relocalization is handled by the next effect.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        setStartupError(null);
        await runStartupStep(
          "upgrading private learning memory",
          enforceLearningOnlyMemory,
        );
        await runStartupStep(
          "preparing learning capabilities",
          ensureBuiltInLearningAgents,
        );
        await runStartupStep("preparing training modes", ensureBuiltInDrills);

        await runStartupStep(
          "loading learning capabilities",
          refreshLearningAgents,
        );
        await runStartupStep("loading training modes", refreshDrills);
        const id = await runStartupStep(
          "opening the last conversation",
          ensureActiveConversation,
        );
        if (cancelled) return;
        setActiveId(id ?? draftId);
        await runStartupStep("loading conversations", refresh);
        if (cancelled) return;
        setReady(true);
        // First run (no history at all): walk through languages + provider setup once.
        // Existing users get the flag set silently so the wizard never appears.
        const onboarded = await getAppState(ONBOARDING_DONE_KEY);
        if (!onboarded) {
          const convs = await listConversations();
          if (convs.length === 0) setOnboardingOpen(true);
          else await setAppState(ONBOARDING_DONE_KEY, "1");
        }
        // Run-log retention: prune old finished agent_job rows in the background after the UI is up.
        void pruneAgentJobs().catch(() => {});
      } catch (error) {
        if (!cancelled) {
          setStartupError(formatStartupError(error));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh, refreshLearningAgents, startupAttempt]);

  // Re-localize the drill summaries when the UI language changes (names/descriptions come from the
  // drill documents' locales map). Runs once on mount too, which is harmless — the startup effect's
  // refreshDrills (after seeding) wins the race.
  useEffect(() => {
    if (ready) void refreshDrills();
  }, [ready, refreshDrills]);

  function selectConversation(id: string) {
    setActiveConversationId(id); // persist; no view transition
    navigateTo({ view: "chat", activeId: id });
  }

  function openEditedConversation(id: string, text?: string) {
    setPendingEditInput(
      text === undefined ? null : { conversationId: id, text },
    );
    selectConversation(id);
  }

  async function materializeDraftConversation(id: string) {
    await createConversation(undefined, id);
    setActiveConversationId(id);
    setDraftId((current) => (current === id ? crypto.randomUUID() : current));
    setDraftKind("chat");
    await refresh();
  }

  // Materialize a drill draft into a real drill conversation seeded with the chosen params. Called by
  // ChatView before the AI kickoff, so the conversation row (with the drill modifier) exists when the
  // drill opens. Item-targeting drills are titled from the snapshotted item labels.
  async function materializeDrillDraft(
    id: string,
    drill: DrillSummary,
    params: DrillParams,
  ) {
    const title = params.items?.length
      ? `${drill.name} · ${params.items.map((item) => item.label).join(" / ")}`
      : undefined;
    await createDrillConversation({ id: drill.id, def: drill.def }, params, {
      title,
      id,
    });
    setActiveConversationId(id);
    setDraftId((current) => (current === id ? crypto.randomUUID() : current));
    setDraftKind("chat");
    setDraftDrill(null);
    await refresh();
  }

  // Materialize a new-chat draft seeded with a chosen topic into a real practice conversation (titled from the topic).
  // Called by ChatView before the AI kickoff, so the conversation row exists when the AI opens the chat on that topic.
  async function materializeTopicDraft(id: string, topic: string) {
    await createConversation(titleFromInput(topic), id);
    setActiveConversationId(id);
    setDraftId((current) => (current === id ? crypto.randomUUID() : current));
    setDraftKind("chat");
    await refresh();
  }

  async function materializeMasteryLessonDraft(
    id: string,
    target: MasteryLessonTarget,
  ) {
    const title = t("mastery.lessonTitle", { label: target.label });
    const agentModifiersJson = JSON.stringify({ masteryLesson: target });
    await createConversation(title, id, { agentModifiersJson });
    setActiveConversationId(id);
    setDraftId((current) => (current === id ? crypto.randomUUID() : current));
    setDraftKind("chat");
    setDraftMasteryLesson(null);
    await refresh();
  }

  async function materializeLearningAgentDraft(id: string, agentId: string) {
    const agent = learningAgents.find((a) => a.id === agentId);
    const title = agent
      ? lessonDisplay(agent, t).name
      : t("app.customLearningFallback");
    await createConversation(title, id, {
      kind: "learning_agent",
      learningAgentId: agentId,
    });
    setActiveConversationId(id);
    setDraftId((current) => (current === id ? crypto.randomUUID() : current));
    setDraftKind("chat");
    setDraftLearningAgentId(null);
    await refresh();
  }

  async function rename(id: string, title: string) {
    await renameConversation(id, title);
    await refresh();
  }

  async function togglePin(id: string, pinned: boolean) {
    await setConversationPinned(id, pinned);
    await refresh();
  }

  async function remove(id: string) {
    await deleteConversation(id);
    const rest = await listConversations();
    setConversations(rest);
    if (id === activeId) {
      const nextId = rest[0]?.id;
      if (nextId) {
        selectConversation(nextId);
      } else {
        clearActiveConversationId();
        openDraftConversation();
      }
    }
  }

  function startTopbarDrag(e: MouseEvent<HTMLElement>) {
    if (e.button !== 0) return;
    if (e.detail > 1) return;
    const target = e.target;
    if (
      target instanceof HTMLElement &&
      target.closest("button,input,textarea,select,a,[data-no-window-drag]")
    )
      return;
    if (!("__TAURI_INTERNALS__" in window)) return;
    void getCurrentWindow().startDragging();
  }

  function startCoachResize(e: ReactPointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = coachWidthForLayout;
    let frame = 0;
    let nextWidth = startWidth;

    function flushResize() {
      frame = 0;
      setCoachWidth(Math.min(COACH_MAX, Math.max(COACH_MIN, nextWidth)));
    }

    function onMove(ev: PointerEvent) {
      nextWidth = startWidth - (ev.clientX - startX);
      if (!frame) frame = requestAnimationFrame(flushResize);
    }

    function finishResize() {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
        setCoachWidth(Math.min(COACH_MAX, Math.max(COACH_MIN, nextWidth)));
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setResizingCoach(false);
    }

    setResizingCoach(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("pointercancel", finishResize);
  }

  if (startupError)
    return (
      <div className="flex h-full min-h-screen items-center justify-center p-8">
        <div className="w-full max-w-lg rounded-2xl border border-border/60 bg-card p-6 shadow-sm">
          <h1 className="m-0 text-ui-title font-semibold">
            {t("startup.title")}
          </h1>
          <p className="mb-0 mt-2 text-ui-body leading-relaxed text-ui-muted">
            {t("startup.description")}
          </p>
          <pre className="mt-4 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-muted/30 p-3 text-ui-caption text-destructive">
            {startupError}
          </pre>
          <Button
            className="mt-4"
            onClick={() => {
              setReady(false);
              setStartupAttempt((value) => value + 1);
            }}
          >
            {t("common.retry")}
          </Button>
        </div>
      </div>
    );

  if (!ready || !activeId)
    return (
      <div className="flex h-full min-h-screen items-center justify-center text-ui-muted">
        {t("common.loading")}
      </div>
    );

  const settingsMode = isSettingsView(view);
  const TOPBAR_TITLES: Partial<Record<MainView, string>> = {
    "conversation-replay": t("viewTitles.conversationReplay"),
    profile: t("viewTitles.profile"),
    mastery: t("viewTitles.mastery"),
    learning: t("viewTitles.learning"),
    "learning-gallery": t("viewTitles.customLearning"),
    listening: t("viewTitles.listening"),
    "dictation-review": t("viewTitles.dictationReview"),
    agents: t("viewTitles.agents"),
    "settings-logs": t("viewTitles.logs"),
    "settings-general": t("viewTitles.general"),
    "settings-llm": t("viewTitles.llm"),
    "settings-stt": t("viewTitles.stt"),
    "settings-tts": t("viewTitles.tts"),
    "settings-commands": t("viewTitles.commands"),
  };
  const topbarTitle =
    view === "chat"
      ? draftActive
        ? draftKind === "learning_agent"
          ? ((activeDraftLearningAgent
              ? lessonDisplay(activeDraftLearningAgent, t).name
              : null) ?? t("app.customLearningFallback"))
          : draftKind === "drill"
            ? (draftDrill?.name ?? t("app.newChat"))
            : t("app.newChat")
        : (activeConversation?.title ?? "")
      : (TOPBAR_TITLES[view] ?? "");
  const secondaryView =
    view === "profile" ? (
      <ProfileView />
    ) : view === "mastery" ? (
      <MasteryView onStartLesson={openMasteryLessonDraft} />
    ) : view === "learning" ? (
      <LearningAgentsView
        onRefresh={refreshLearningAgents}
        onStartLesson={openLearningAgentDraft}
      />
    ) : view === "learning-gallery" ? (
      <CustomLearningView
        drills={drills}
        onStartLesson={openLearningAgentDraft}
        onStartDrill={openDrillDraft}
        onOpenCreate={() => navigateTo({ view: "learning", activeId })}
        onOpenProviderSettings={(kind) =>
          navigateTo({ view: `settings-${kind}`, activeId })
        }
        onRefresh={refreshLearningAgents}
        onRefreshDrills={refreshDrills}
      />
    ) : view === "conversation-replay" ? (
      <ConversationReplayView
        conversations={conversations}
        onOpenProviderSettings={(kind) =>
          navigateTo({ view: `settings-${kind}`, activeId })
        }
      />
    ) : view === "listening" ? (
      <ListeningView
        conversations={conversations}
        onOpenProviderSettings={(kind) =>
          navigateTo({ view: `settings-${kind}`, activeId })
        }
      />
    ) : view === "dictation-review" ? (
      <DictationReviewView
        conversations={conversations}
        onOpenProviderSettings={(kind) =>
          navigateTo({ view: `settings-${kind}`, activeId })
        }
      />
    ) : view === "about" ? (
      <AboutView onOpenOnboarding={() => setOnboardingOpen(true)} />
    ) : view === "agents" ? (
      <AgentLibraryView onOpenView={(v) => navigateTo({ view: v, activeId })} />
    ) : view === "settings-logs" ? (
      <LogsView />
    ) : view === "settings-general" ? (
      <SettingsView section="general" />
    ) : view === "settings-llm" ? (
      <SettingsView section="llm" />
    ) : view === "settings-stt" ? (
      <SettingsView section="stt" />
    ) : view === "settings-tts" ? (
      <SettingsView section="tts" />
    ) : view === "settings-commands" ? (
      <SettingsView section="commands" />
    ) : null;

  return (
    <div
      className="codex-shell"
      data-sidebar-collapsed={sidebarCollapsedForLayout}
      data-coach-open={coachVisible}
      data-compact={smallWindow}
      data-sidebar-resizing={resizingSidebar}
      data-coach-resizing={resizingCoach}
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
          "--coach-width": `${coachWidthForLayout}px`,
        } as CSSProperties
      }
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: custom Tauri chrome drag region */}
      <header
        className="codex-topbar"
        data-tauri-drag-region
        onMouseDown={startTopbarDrag}
      >
        {!smallWindow && (
          <div className="codex-topbar-left">
            <TooltipProvider delayDuration={300}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="codex-chrome-button"
                    onClick={toggleSidebar}
                    aria-label={
                      sidebarCollapsedForLayout
                        ? t("app.expandSidebar")
                        : t("app.collapseSidebar")
                    }
                  >
                    {sidebarCollapsedForLayout ? (
                      <PanelRightIcon />
                    ) : (
                      <PanelLeftIcon />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  align="start"
                  className="flex items-center gap-2"
                >
                  <span>
                    {sidebarCollapsedForLayout
                      ? t("app.expandSidebar")
                      : t("app.collapseSidebar")}
                  </span>
                  <kbd className="rounded border border-border/60 bg-muted px-1.5 py-0.5 font-sans text-ui-caption text-ui-muted">
                    {actionShortcutLabel("toggle-sidebar")}
                  </kbd>
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="codex-chrome-button"
                    onClick={goBack}
                    disabled={backStack.length === 0}
                    aria-label={t("app.back")}
                  >
                    <ChevronLeftIcon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  align="start"
                  className="flex items-center gap-2"
                >
                  <span>{t("app.back")}</span>
                  <kbd className="rounded border border-border/60 bg-muted px-1.5 py-0.5 font-sans text-ui-caption text-ui-muted">
                    {actionShortcutLabel("navigate-back")}
                  </kbd>
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="codex-chrome-button"
                    onClick={goForward}
                    disabled={forwardStack.length === 0}
                    aria-label={t("app.forward")}
                  >
                    <ChevronRightIcon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  align="start"
                  className="flex items-center gap-2"
                >
                  <span>{t("app.forward")}</span>
                  <kbd className="rounded border border-border/60 bg-muted px-1.5 py-0.5 font-sans text-ui-caption text-ui-muted">
                    {actionShortcutLabel("navigate-forward")}
                  </kbd>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        )}
        {!smallWindow && (
          <div className="codex-titlebar">
            <span className="truncate">{topbarTitle}</span>
          </div>
        )}
        <div className="codex-topbar-right">
          <TooltipProvider delayDuration={300}>
            {!smallWindow && (
              <>
                {sidebarCollapsedForLayout && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="codex-chrome-button"
                        onClick={openDraftConversation}
                        aria-label={t("app.newChat")}
                      >
                        <SquarePenIcon />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent
                      side="bottom"
                      align="end"
                      className="flex items-center gap-2"
                    >
                      <span>{t("app.newChat")}</span>
                      <kbd className="rounded border border-border/60 bg-muted px-1.5 py-0.5 font-sans text-ui-caption text-ui-muted">
                        {actionShortcutLabel("new-chat")}
                      </kbd>
                    </TooltipContent>
                  </Tooltip>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="codex-chrome-button"
                      onClick={() => setPaletteOpen(true)}
                      aria-label={t("app.search")}
                    >
                      <SearchIcon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent
                    side="bottom"
                    align="end"
                    className="flex items-center gap-2"
                  >
                    <span>{t("app.search")}</span>
                    <kbd className="rounded border border-border/60 bg-muted px-1.5 py-0.5 font-sans text-ui-caption text-ui-muted">
                      {actionShortcutLabel("command-palette")}
                    </kbd>
                  </TooltipContent>
                </Tooltip>
              </>
            )}
            {!smallWindow && (
              <span className="codex-topbar-divider" aria-hidden />
            )}
            {/* View-toggle cluster: pinned to the far-right edge. */}
            <div className="codex-topbar-group">
              {!smallWindow && coachEligible && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="codex-chrome-button"
                      onClick={toggleCoach}
                      data-active={coachVisible}
                      aria-pressed={coachVisible}
                      aria-label={
                        coachVisible ? t("app.hideCoach") : t("app.showCoach")
                      }
                    >
                      <GraduationCapIcon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent
                    side="bottom"
                    align="end"
                    className="flex items-center gap-2"
                  >
                    <span>
                      {coachVisible ? t("app.hideCoach") : t("app.showCoach")}
                    </span>
                    {coachToggleShortcut && (
                      <kbd className="rounded border border-border/60 bg-muted px-1.5 py-0.5 font-sans text-ui-caption text-ui-muted">
                        {coachToggleShortcut}
                      </kbd>
                    )}
                  </TooltipContent>
                </Tooltip>
              )}
              {smallWindow && coachEligible && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="codex-chrome-button"
                      onClick={openFullCoach}
                      aria-label={t("app.openFullCoach")}
                    >
                      <GraduationCapIcon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" align="end">
                    <span>{t("app.openFullCoach")}</span>
                  </TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="codex-chrome-button"
                    onClick={toggleSmallWindow}
                    data-active={smallWindow}
                    aria-pressed={smallWindow}
                    aria-label={
                      smallWindow
                        ? t("app.exitSmallWindow")
                        : t("app.smallWindow")
                    }
                  >
                    {smallWindow ? <Maximize2Icon /> : <Minimize2Icon />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="end">
                  <span>
                    {smallWindow
                      ? t("app.exitSmallWindow")
                      : t("app.smallWindow")}
                  </span>
                </TooltipContent>
              </Tooltip>
            </div>
          </TooltipProvider>
        </div>
        {isWindows() && <WindowControls />}
      </header>

      <div className="contents" data-focus-zone="sidebar">
        <Sidebar
          conversations={conversations}
          activeId={activeId}
          newChatActive={draftActive && draftKind === "chat"}
          view={view}
          onSelect={selectConversation}
          onNewChat={openDraftConversation}
          onRename={(id, t) => void rename(id, t)}
          onDelete={(id) => void remove(id)}
          onTogglePin={(id, pinned) => void togglePin(id, pinned)}
          onOpenView={(v) => navigateTo({ view: v, activeId })}
          settingsMode={settingsMode}
          onExitSettings={() => navigateTo({ view: "chat", activeId })}
          width={sidebarWidth}
          onResize={(w) =>
            setSidebarWidth(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)))
          }
          onResizeStart={() => setResizingSidebar(true)}
          onResizeEnd={() => setResizingSidebar(false)}
        />
      </div>

      <main className="codex-main relative flex min-h-0 flex-col overflow-hidden">
        <div
          className="flex min-h-0 flex-1 flex-col data-[hidden=true]:hidden"
          data-hidden={!smallWindow && view !== "chat"}
        >
          <ChatView
            key={activeId}
            conversationId={activeId}
            isDraft={chatIsDraft}
            drillDraft={
              chatIsDraft && draftKind === "drill" ? draftDrill : null
            }
            isLearningAgentDraft={chatIsDraft && draftKind === "learning_agent"}
            learningAgentDraft={activeDraftLearningAgent}
            mode={currentChatKind}
            initialMasteryLesson={
              chatIsDraft ? (draftMasteryLesson ?? undefined) : undefined
            }
            initialInput={
              pendingEditInput?.conversationId === activeId
                ? pendingEditInput.text
                : undefined
            }
            onInitialInputConsumed={() => setPendingEditInput(null)}
            onCreateDraftConversation={materializeDraftConversation}
            onCreateDrillDraft={materializeDrillDraft}
            onCreateTopicDraft={materializeTopicDraft}
            onCreateMasteryLessonDraft={materializeMasteryLessonDraft}
            onCreateLearningAgentDraft={materializeLearningAgentDraft}
            onActivity={() => void refresh()}
            onTurnsChange={setCoachTurns}
            onNavigateConversation={openEditedConversation}
            onOpenCommandSettings={() =>
              navigateTo({ view: "settings-commands", activeId })
            }
            onOpenProviderSettings={(kind) =>
              navigateTo({ view: `settings-${kind}`, activeId })
            }
            compact={smallWindow}
          />
        </div>
        {!smallWindow && secondaryView && (
          <div key={view} className="codex-secondary-view">
            {secondaryView}
          </div>
        )}
      </main>

      {coachVisible && (
        <aside className="codex-coach" tabIndex={-1}>
          <div
            className="codex-coach-resizer"
            onPointerDown={startCoachResize}
            title={t("sidebar.resizeTooltip")}
          />
          <CoachPanel
            turns={coachTurns}
            conversationId={activeId}
            onOpenView={(v) => navigateTo({ view: v, activeId })}
            onJumpToTurn={jumpToTurn}
          />
        </aside>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        conversations={conversations}
        learningAgents={learningAgents}
        drills={drills}
        onSelectConversation={selectConversation}
        onStartLearningAgent={openLearningAgentDraft}
        onNewChat={openDraftConversation}
        onStartDrill={openDrillDraft}
      />

      <KeyboardShortcutsDialog
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      {onboardingOpen && (
        <OnboardingWizard
          onDone={() => {
            setOnboardingOpen(false);
            void setAppState(ONBOARDING_DONE_KEY, "1");
          }}
        />
      )}

      {toast && (
        <div
          className="-translate-x-1/2 fixed bottom-20 left-1/2 z-[150] flex max-w-[min(90vw,30rem)] items-center gap-3 rounded-lg border border-destructive/30 bg-card px-4 py-3 text-ui-body text-foreground shadow-modal-small"
          role="status"
          aria-live="polite"
        >
          <span className="min-w-0 flex-1">{toast}</span>
          <button
            type="button"
            className="shrink-0 text-ui-muted transition-colors hover:text-foreground"
            onClick={() => setToast(null)}
            aria-label={t("common.close")}
          >
            <XIcon size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
