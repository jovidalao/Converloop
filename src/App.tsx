import {
  ChevronLeftIcon,
  ChevronRightIcon,
  Maximize2Icon,
  Minimize2Icon,
  PanelLeftIcon,
  SearchIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AboutView } from "./components/AboutView";
import { AgentLibraryView } from "./components/AgentLibraryView";
import { AnnotationIsland } from "./components/AnnotationIsland";
import { ChatView, type ComposerDraft } from "./components/ChatView";
import { CommandPalette } from "./components/CommandPalette";
import { CustomLearningView } from "./components/CustomLearningView";
import { DictationReviewView } from "./components/DictationReviewView";
import { KeyboardShortcutsDialog } from "./components/KeyboardShortcutsDialog";
import { LearningAgentsView } from "./components/LearningAgentsView";
import { ListeningView } from "./components/ListeningView";
import { LogsView } from "./components/LogsView";
import { LookupDetail } from "./components/LookupDetail";
import { lessonDisplay } from "./components/lesson-display";
import { MasteryView } from "./components/MasteryView";
import { OnboardingWizard } from "./components/OnboardingWizard";
import { ProfileView } from "./components/ProfileView";
import { SentenceBook } from "./components/SentenceBook";
import { type SettingsSection, SettingsView } from "./components/SettingsView";
import { type MainView, SETTINGS_PAGES, Sidebar } from "./components/Sidebar";
import { UpdateNotice } from "./components/UpdateNotice";
import { Button } from "./components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./components/ui/tooltip";
import { WindowControls } from "./components/WindowControls";
import { getProvider, useConfig } from "./config";
import { pruneAgentJobs } from "./db/agent-jobs";
import { getAppState, setAppState } from "./db/app-state";
import {
  type ConversationMeta,
  clearActiveConversationId,
  conversationType,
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
import { normalizeMasteryLanguageScope } from "./db/mastery-scope";
import { getTurn } from "./db/turns";
import { type Scene, sceneSession } from "./drills/scenes";
import { drillSummary, ensureBuiltInDrills, listDrills } from "./drills/store";
import type { DrillParams, DrillSummary } from "./drills/types";
import { useTranslation } from "./i18n";
import {
  actionShortcutLabel,
  matchesActionShortcut,
  useKeybindings,
} from "./lib/app-actions";
import {
  DETAIL_MAX_WIDTH,
  DETAIL_MIN_WIDTH,
  detailMaxWidth,
  resolveDetailLayout,
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  sidebarLimit,
} from "./lib/detail-layout";
import {
  backDetail,
  closeDetail,
  setDetailSlot,
  useDetailState,
} from "./lib/detail-panel";
import type { MasteryLessonTarget } from "./lib/mastery-lesson";
import { isWindows } from "./lib/platform";
import { useWorkspaceMotion } from "./lib/view-transition";
import { isDesktopRuntime } from "./native";
import { getCurrentWindow } from "./native/window";
import { flushMaintainerSoon } from "./profile/maintainer-runner";
import { enforceLearningOnlyMemory } from "./profile/privacy-migration";
import { reloadCustomRuntimeAgents } from "./runtime";

type AppLocation = {
  view: MainView;
  activeId: string;
};

type PracticeStart =
  | { kind: "drill"; drill: DrillSummary }
  | { kind: "learning_agent"; agentId: string }
  | { kind: "mastery"; target: MasteryLessonTarget };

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
const SETTINGS_VIEWS: ReadonlySet<MainView> = new Set(
  SETTINGS_PAGES.flatMap(({ view, also }) => (also ? [view, also] : [view])),
);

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

// Drizzle and the SQLite bridge wrap the real failure (failed migration, missing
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

const shown = (element: Element) => element.getClientRects().length > 0;

function App() {
  const { t, locale } = useTranslation();
  // Subscribe so topbar/sidebar shortcut labels refresh when a chord is remapped.
  useKeybindings();
  const languageScope = normalizeMasteryLanguageScope(
    useConfig().targetLanguage,
  );
  const [conversations, setConversations] = useState<ConversationMeta[]>([]);
  const [learningAgents, setLearningAgents] = useState<LearningAgentMeta[]>([]);
  // Training modes (drills) from the training center: built-ins + custom, localized for display.
  const [drills, setDrills] = useState<DrillSummary[]>([]);
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [startupAttempt, setStartupAttempt] = useState(0);
  const drafts = useRef(new Map<string, ComposerDraft>());
  const [draftId, setDraftId] = useState(() => crypto.randomUUID());
  // A training start belongs to its history entry. It must never replace the
  // learner's unsent free-chat draft, even while the training page is open.
  const [practiceStarts, setPracticeStarts] = useState<
    Record<string, PracticeStart>
  >({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [view, setView] = useState<MainView>("chat");
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("sidebarCollapsed") === "true",
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sidebarButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    localStorage.setItem("sidebarCollapsed", String(collapsed));
  }, [collapsed]);
  // The detail area belongs to whatever message opened it: never restored at launch.
  const detail = useDetailState();
  const detailOpen = detail.stack.length > 0;
  const shellRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const [smallWindow, setSmallWindow] = useState(
    () => localStorage.getItem("smallWindow") === "true",
  );
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const windowQueue = useRef(Promise.resolve());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [scenePreview, setScenePreview] = useState<Scene | null>(null);
  const clearScenePreview = useCallback(() => setScenePreview(null), []);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [pendingEditInput, setPendingEditInput] = useState<{
    conversationId: string;
    text: string;
  } | null>(null);
  // A message another page asked to go back to. A new object every time, so the
  // same message can be revealed twice.
  const [reveal, setReveal] = useState<{
    conversationId: string;
    turnId: string;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const [resizingDetail, setResizingDetail] = useState(false);
  const [backStack, setBackStack] = useState<AppLocation[]>([]);
  const [forwardStack, setForwardStack] = useState<AppLocation[]>([]);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(localStorage.getItem("sidebarWidth"));
    return saved >= SIDEBAR_MIN && saved <= SIDEBAR_MAX
      ? saved
      : SIDEBAR_DEFAULT;
  });
  const [detailWidth, setDetailWidth] = useState(() => {
    // Keeps the key from when this column only showed reply ideas.
    const saved = Number(localStorage.getItem("replyIdeasWidth"));
    return saved >= DETAIL_MIN_WIDTH && saved <= DETAIL_MAX_WIDTH ? saved : 336;
  });

  useEffect(() => {
    localStorage.setItem("sidebarWidth", String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    localStorage.setItem("replyIdeasWidth", String(detailWidth));
  }, [detailWidth]);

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
  const start = activeId ? practiceStarts[activeId] : undefined;
  const draftDrill = start?.kind === "drill" ? start.drill : null;
  const draftMasteryLesson =
    start?.kind === "mastery" ? start.target : undefined;
  const chatIsDraft = activeId === draftId || !!start;
  const draftActive = view === "chat" && chatIsDraft;
  useEffect(() => {
    if (
      !ready ||
      !draftActive ||
      onboardingOpen ||
      start ||
      paletteOpen ||
      shortcutsOpen
    )
      return;
    const frame = requestAnimationFrame(() => {
      if (!document.querySelector("dialog[open], [data-modal-overlay]"))
        document
          .querySelector<HTMLTextAreaElement>(".chat-compose textarea")
          ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, draftActive, onboardingOpen, start, paletteOpen, shortcutsOpen]);
  useEffect(() => {
    if (!ready) return;
    const retained = new Set([
      activeId,
      ...backStack.map((loc) => loc.activeId),
      ...forwardStack.map((loc) => loc.activeId),
    ]);
    const stale = Object.keys(practiceStarts).filter((id) => !retained.has(id));
    if (stale.length)
      setPracticeStarts((current) => {
        const next = { ...current };
        for (const id of stale) delete next[id];
        return next;
      });
    const saved = new Set(conversations.map((conv) => conv.id));
    for (const id of drafts.current.keys()) {
      if (id !== draftId && !saved.has(id) && !retained.has(id))
        drafts.current.delete(id);
    }
  }, [
    ready,
    activeId,
    draftId,
    conversations,
    backStack,
    forwardStack,
    practiceStarts,
  ]);
  const activeDraftLearningAgent =
    start?.kind === "learning_agent"
      ? (learningAgents.find((a) => a.id === start.agentId) ?? null)
      : null;
  const currentChatKind =
    activeConversation?.kind ??
    (start?.kind === "learning_agent" ? "learning_agent" : "practice");
  const maxLeft = sidebarLimit(viewportWidth);
  const preferredLeft = Math.min(sidebarWidth, maxLeft);
  const detailLayout = resolveDetailLayout({
    viewportWidth,
    sidebarCollapsed: collapsed,
    sidebarWidth: preferredLeft,
    panelOpen: detailOpen,
    panelWidth: detailWidth,
    smallWindow,
  });
  const resizeLimit = detailOpen
    ? sidebarLimit(viewportWidth - DETAIL_MIN_WIDTH)
    : maxLeft;
  const drawer = detailLayout.overlay && !smallWindow;
  const floating = drawer && drawerOpen;
  const sidebarCollapsedForLayout = detailLayout.sidebarCollapsed && !floating;
  const sidebarWidthForLayout = drawer
    ? Math.min(320, Math.max(SIDEBAR_DEFAULT, sidebarWidth))
    : preferredLeft;
  const mainRef = useWorkspaceMotion(
    view === "chat" ? (activeId ?? "chat") : view,
    isSettingsView(view),
    smallWindow,
  );
  useEffect(() => {
    if (!drawer) setDrawerOpen(false);
  }, [drawer]);
  useEffect(() => {
    if (floating)
      document
        .querySelector<HTMLElement>(".codex-sidebar")
        ?.focus({ preventScroll: true });
  }, [floating]);
  // Keyboard opens and full-width details take focus; a mouse open leaves the
  // caret in the draft. Closing hands focus back to where it came from.
  useLayoutEffect(() => {
    if (!detailOpen) return;
    const origin = document.activeElement;
    return () => {
      if (document.activeElement && document.activeElement !== document.body)
        return;
      const target =
        origin instanceof HTMLElement &&
        origin !== document.body &&
        shown(origin)
          ? origin
          : document.querySelector<HTMLElement>(".codex-main textarea");
      target?.focus({ preventScroll: true });
    };
  }, [detailOpen]);
  useEffect(() => {
    const panel = detailRef.current;
    if (!panel || !(detail.focus || detailLayout.single)) return;
    // A detail that starts with a field has already put the caret there.
    const current = document.activeElement;
    if (current && panel.contains(current) && shown(current)) return;
    panel.focus({ preventScroll: true });
  }, [detail, detailLayout.single]);
  const detailMaxForLayout =
    detailMaxWidth({
      viewportWidth,
      sidebarCollapsed: detailLayout.sidebarCollapsed,
      sidebarWidth: sidebarWidthForLayout,
    }) ?? DETAIL_MIN_WIDTH;

  // Keep rapid toggles ordered. Native hosts own the main frame so a
  // compact resize can never overwrite the geometry used to restore it.
  useEffect(() => {
    if (!isDesktopRuntime()) return;
    let cancelled = false;
    const animate =
      ready && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    windowQueue.current = windowQueue.current
      .then(async () => {
        if (cancelled) return;
        const actual = await getCurrentWindow().setCompact(
          smallWindow,
          animate,
        );
        if (cancelled) return;
        localStorage.setItem("smallWindow", String(actual));
        if (actual !== smallWindow) {
          setSmallWindow(actual);
          setToast(t("app.windowFullScreen"));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSmallWindow(false);
          setToast(t("app.windowResizeFailed"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [smallWindow, ready, t]);

  // Top-level lightweight toast (e.g. a derivation failure): auto-dismisses
  // after a few seconds, and can also be closed manually.
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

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
    if (drawer) setDrawerOpen((open) => !open);
    else setCollapsed((c) => !c);
  }, [drawer]);
  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    sidebarButton.current?.focus({ preventScroll: true });
  }, []);

  const toggleSmallWindow = useCallback(() => {
    setSmallWindow((c) => !c);
  }, []);

  const applyLocation = useCallback(
    (loc: AppLocation) => {
      setDrawerOpen(false);
      closeDetail(); // a detail never follows the learner to another page
      if (isSettingsView(loc.view) && smallWindow) setSmallWindow(false);
      if (
        loc.view === "chat" &&
        loc.activeId !== draftId &&
        conversations.some((c) => c.id === loc.activeId)
      ) {
        setActiveConversationId(loc.activeId);
      }
      setActiveId(loc.activeId);
      setView(loc.view);
    },
    [conversations, draftId, smallWindow],
  );

  const navigateTo = useCallback(
    (loc: AppLocation) => {
      if (!activeId) {
        applyLocation(loc);
        return;
      }
      const current = { view, activeId };
      if (sameLocation(current, loc)) {
        setDrawerOpen(false);
        return;
      }
      setBackStack((stack) => [...stack, current].slice(-50));
      setForwardStack([]);
      applyLocation(loc);
    },
    [activeId, applyLocation, view],
  );

  const goBack = useCallback(() => {
    const next = backStack.at(-1);
    if (!activeId || !next) return;
    setForwardStack((stack) => [...stack, { view, activeId }].slice(-50));
    setBackStack((stack) => stack.slice(0, -1));
    applyLocation(next);
  }, [activeId, applyLocation, view, backStack]);

  function leaveSettings() {
    const origin = [...backStack]
      .reverse()
      .find((loc) => !isSettingsView(loc.view));
    navigateTo(origin ?? { view: "chat", activeId: activeId ?? draftId });
  }

  const goForward = useCallback(() => {
    const next = forwardStack.at(-1);
    if (!activeId || !next) return;
    setBackStack((stack) => [...stack, { view, activeId }].slice(-50));
    setForwardStack((stack) => stack.slice(0, -1));
    applyLocation(next);
  }, [activeId, applyLocation, view, forwardStack]);

  const openDraftConversation = useCallback(() => {
    navigateTo({ view: "chat", activeId: draftId });
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLTextAreaElement>(".chat-compose textarea")
        ?.focus(),
    );
  }, [navigateTo, draftId]);

  const openPracticeStart = useCallback(
    (page: PracticeStart) => {
      const id = crypto.randomUUID();
      setPracticeStarts((pages) => ({ ...pages, [id]: page }));
      navigateTo({ view: "chat", activeId: id });
    },
    [navigateTo],
  );
  const openDrillDraft = useCallback(
    (drill: DrillSummary) => openPracticeStart({ kind: "drill", drill }),
    [openPracticeStart],
  );
  const openLearningAgentDraft = useCallback(
    (agentId: string) => openPracticeStart({ kind: "learning_agent", agentId }),
    [openPracticeStart],
  );
  const openMasteryLessonDraft = useCallback(
    (target: MasteryLessonTarget) =>
      openPracticeStart({ kind: "mastery", target }),
    [openPracticeStart],
  );

  const focusPanel = useCallback(
    (panel: "sidebar" | "chat") => {
      if (panel === "sidebar") {
        if (smallWindow) setSmallWindow(false);
        if (drawer) setDrawerOpen(true);
        else setCollapsed(false);
        requestAnimationFrame(() => {
          document.querySelector<HTMLElement>(".codex-sidebar")?.focus();
        });
        return;
      }
      if (detailLayout.single) closeDetail();
      if (activeId) navigateTo({ view: "chat", activeId });
      requestAnimationFrame(() => {
        const input = document.querySelector<HTMLTextAreaElement>(
          ".codex-main textarea",
        );
        input?.focus();
      });
    },
    [activeId, navigateTo, drawer, smallWindow, detailLayout.single],
  );

  // ⌘, settings · ⌘B sidebar · ⌘N new chat · ⌘1/2 focus the two persistent panes · ⌘/ shortcuts.
  useEffect(() => {
    if (onboardingOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (
        e.key === "Escape" &&
        floating &&
        !document.querySelector(
          '[data-modal-overlay],dialog[open],[role="menu"]',
        ) &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        closeDrawer();
        return;
      }
      if (
        e.key === "Escape" &&
        detailOpen &&
        !document.querySelector(
          '[data-modal-overlay],dialog[open],[role="menu"]',
        )
      ) {
        e.preventDefault();
        backDetail();
        return;
      }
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
      if (
        matchesActionShortcut(e, "toggle-sidebar") &&
        !smallWindow &&
        (!inField ||
          (e.target instanceof HTMLTextAreaElement &&
            e.target.closest(".codex-main")))
      ) {
        e.preventDefault();
        toggleSidebar();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeId,
    onboardingOpen,
    floating,
    detailOpen,
    closeDrawer,
    smallWindow,
    navigateTo,
    toggleSidebar,
    openDraftConversation,
    focusPanel,
    goBack,
    goForward,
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

        // First run (no history at all): walk through languages + provider setup once.
        // Existing users get the flag set silently so the wizard never appears.
        const onboarded = await getAppState(ONBOARDING_DONE_KEY);
        if (!onboarded) {
          const convs = await listConversations();
          if (convs.length === 0) setOnboardingOpen(true);
          else await setAppState(ONBOARDING_DONE_KEY, "1");
        }
        if (cancelled) return;
        setReady(true);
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

  const scenePending = useRef(false);
  async function startScene(scene: Scene) {
    if (scenePending.current || !activeId) return;
    scenePending.current = true;
    try {
      if (!(await getProvider())) {
        navigateTo({ view: "settings-llm", activeId });
        return;
      }
      const { drill, params, title } = sceneSession(
        scene,
        locale.startsWith("zh") ? "zh" : "en",
      );
      const id = await createDrillConversation(drill, params, { title });
      await refresh();
      selectConversation(id);
    } catch (error) {
      setToast(error instanceof Error ? error.message : String(error));
    } finally {
      scenePending.current = false;
    }
  }

  /** The newest conversation in the language being learned. */
  function latestConversation(match: (c: ConversationMeta) => boolean) {
    return conversations.reduce<ConversationMeta | undefined>(
      (latest, c) =>
        c.targetLanguage === languageScope &&
        match(c) &&
        (!latest || c.updatedAt > latest.updatedAt)
          ? c
          : latest,
      undefined,
    );
  }

  function selectConversation(id: string) {
    setActiveConversationId(id);
    navigateTo({ view: "chat", activeId: id });
  }

  // From the sentence book back to the exact message. If the source is gone the
  // learner stays where they are and is told why.
  async function openSource(id: string, turnId?: string | null) {
    if (!conversations.some((conversation) => conversation.id === id)) {
      setToast(t("book.sourceGone"));
      return;
    }
    if (turnId) {
      if (await getTurn(turnId)) setReveal({ conversationId: id, turnId });
      else setToast(t("book.turnGone"));
    }
    selectConversation(id);
  }

  function openEditedConversation(id: string, text?: string) {
    setPendingEditInput(
      text === undefined ? null : { conversationId: id, text },
    );
    selectConversation(id);
  }

  async function finishDraft(id: string) {
    if (id === draftId) setDraftId(crypto.randomUUID());
    else
      setPracticeStarts((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    await refresh();
  }

  async function materializeDraftConversation(id: string) {
    await createConversation(undefined, id);
    setActiveConversationId(id);
    await finishDraft(id);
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
    await finishDraft(id);
  }

  // Materialize a new-chat draft seeded with a chosen topic into a real practice conversation (titled from the topic).
  // Called by ChatView before the AI kickoff, so the conversation row exists when the AI opens the chat on that topic.
  async function materializeTopicDraft(id: string, topic: string) {
    await createConversation(titleFromInput(topic), id);
    setActiveConversationId(id);
    await finishDraft(id);
  }

  async function materializeMasteryLessonDraft(
    id: string,
    target: MasteryLessonTarget,
  ) {
    const title = t("mastery.lessonTitle", { label: target.label });
    const agentModifiersJson = JSON.stringify({ masteryLesson: target });
    await createConversation(title, id, { agentModifiersJson });
    setActiveConversationId(id);
    await finishDraft(id);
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
    await finishDraft(id);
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
    drafts.current.delete(id);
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
    setBackStack((stack) => stack.filter((loc) => loc.activeId !== id));
    setForwardStack((stack) => stack.filter((loc) => loc.activeId !== id));
  }

  function startDetailResize(e: ReactPointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = detailLayout.panelWidth;
    let frame = 0;
    let nextWidth = startWidth;

    function flushResize() {
      frame = 0;
      setDetailWidth(
        Math.min(detailMaxForLayout, Math.max(DETAIL_MIN_WIDTH, nextWidth)),
      );
    }

    function onMove(ev: PointerEvent) {
      nextWidth = startWidth - (ev.clientX - startX);
      if (!frame) frame = requestAnimationFrame(flushResize);
    }

    function finishResize() {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
        setDetailWidth(
          Math.min(detailMaxForLayout, Math.max(DETAIL_MIN_WIDTH, nextWidth)),
        );
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setResizingDetail(false);
    }

    setResizingDetail(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("pointercancel", finishResize);
  }

  function resizeDetailWithKeyboard(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 32 : 16;
    let nextWidth: number | null = null;
    if (event.key === "ArrowLeft") {
      nextWidth = detailLayout.panelWidth + step;
    } else if (event.key === "ArrowRight") {
      nextWidth = detailLayout.panelWidth - step;
    } else if (event.key === "Home") {
      nextWidth = DETAIL_MIN_WIDTH;
    } else if (event.key === "End") {
      nextWidth = detailMaxForLayout;
    }
    if (nextWidth === null) return;
    event.preventDefault();
    setDetailWidth(
      Math.min(detailMaxForLayout, Math.max(DETAIL_MIN_WIDTH, nextWidth)),
    );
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

  if (onboardingOpen)
    return (
      <OnboardingWizard
        onDone={() => {
          setOnboardingOpen(false);
          void setAppState(ONBOARDING_DONE_KEY, "1");
        }}
      />
    );
  const settingsMode = isSettingsView(view);
  const settingsPage = SETTINGS_PAGES.find(
    (page) => page.view === view || page.also === view,
  );
  const TOPBAR_TITLES: Partial<Record<MainView, string>> = {
    mastery: t("viewTitles.mastery"),
    learning: t("viewTitles.learning"),
    "learning-gallery": t("viewTitles.customLearning"),
    book: t("book.title"),
    listening: t("viewTitles.listening"),
    "dictation-review": t("viewTitles.dictationReview"),
  };
  const topbarTitle =
    view === "chat"
      ? draftActive
        ? start?.kind === "learning_agent"
          ? ((activeDraftLearningAgent
              ? lessonDisplay(activeDraftLearningAgent, t).name
              : null) ?? t("app.customLearningFallback"))
          : start?.kind === "drill"
            ? (draftDrill?.name ?? t("app.newChat"))
            : t("app.newChat")
        : (activeConversation?.title ?? "")
      : settingsPage
        ? t(settingsPage.label)
        : (TOPBAR_TITLES[view] ?? "");
  const secondaryView =
    view === "profile" ? (
      <ProfileView />
    ) : view === "mastery" ? (
      <MasteryView
        onOpenConversation={openSource}
        onStartLesson={openMasteryLessonDraft}
      />
    ) : view === "learning" ? (
      <LearningAgentsView
        onRefresh={refreshLearningAgents}
        onStartLesson={openLearningAgentDraft}
      />
    ) : view === "learning-gallery" ? (
      <CustomLearningView
        drills={drills}
        recent={latestConversation((c) => conversationType(c) !== "practice")}
        onResume={selectConversation}
        onStartLesson={openLearningAgentDraft}
        onStartMasteryLesson={openMasteryLessonDraft}
        onStartScene={startScene}
        scenePreview={scenePreview}
        onScenePreviewed={clearScenePreview}
        onStartDrill={openDrillDraft}
        onOpenCreate={() => navigateTo({ view: "learning", activeId })}
        onRefresh={refreshLearningAgents}
        onRefreshDrills={refreshDrills}
      />
    ) : view === "book" ? (
      <SentenceBook open={openSource} />
    ) : view === "listening" ? (
      <ListeningView
        conversations={conversations}
        onOpenProviderSettings={(kind) =>
          navigateTo({ view: `settings-${kind}`, activeId })
        }
        onOpenDictation={() =>
          navigateTo({ view: "dictation-review", activeId })
        }
      />
    ) : view === "dictation-review" ? (
      <DictationReviewView
        conversations={conversations}
        onOpenProviderSettings={(kind) =>
          navigateTo({ view: `settings-${kind}`, activeId })
        }
        onOpenListening={() => navigateTo({ view: "listening", activeId })}
      />
    ) : view === "about" ? (
      <AboutView onOpenOnboarding={() => setOnboardingOpen(true)} />
    ) : view === "agents" ? (
      <AgentLibraryView onOpenView={(v) => navigateTo({ view: v, activeId })} />
    ) : view === "settings-logs" ? (
      <LogsView />
    ) : view.startsWith("settings-") ? (
      <SettingsView
        section={view.slice("settings-".length) as SettingsSection}
        onOpenView={(v) => navigateTo({ view: v, activeId })}
      />
    ) : null;

  return (
    <div
      ref={shellRef}
      className="codex-shell"
      data-sidebar-collapsed={sidebarCollapsedForLayout}
      data-detail-open={detailOpen}
      data-compact={smallWindow}
      data-drawer={drawer}
      data-floating={floating}
      data-inspector-page={detailLayout.single}
      data-sidebar-resizing={resizingSidebar}
      data-detail-resizing={resizingDetail}
      style={
        {
          "--sidebar-width": `${sidebarWidthForLayout}px`,
          "--detail-width": `${detailLayout.panelWidth}px`,
        } as CSSProperties
      }
    >
      {/* Dragging is handled natively by the app-region CSS on this attribute. */}
      <header className="codex-topbar" data-drag-region>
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
                    ref={sidebarButton}
                    aria-controls="workspace-sidebar"
                    aria-expanded={!sidebarCollapsedForLayout}
                    onClick={toggleSidebar}
                    aria-label={
                      sidebarCollapsedForLayout
                        ? t("app.expandSidebar")
                        : t("app.collapseSidebar")
                    }
                  >
                    <PanelLeftIcon />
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
            <span key={topbarTitle} className="truncate">
              {topbarTitle}
            </span>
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
                {(sidebarCollapsedForLayout || settingsMode) && (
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
                )}
              </>
            )}
            {!smallWindow && (sidebarCollapsedForLayout || settingsMode) && (
              <span className="codex-topbar-divider" aria-hidden />
            )}
            {/* View-toggle cluster: pinned to the far-right edge. */}
            <div className="codex-topbar-group">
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

      {floating && (
        <button
          type="button"
          className="workspace-scrim"
          onClick={closeDrawer}
          tabIndex={-1}
          aria-label={t("app.collapseSidebar")}
        />
      )}
      <div className="contents" data-focus-zone="sidebar">
        <UpdateNotice />
        <Sidebar
          conversations={conversations}
          activeId={activeId}
          newChatActive={draftActive && !start}
          view={view}
          onSelect={selectConversation}
          onNewChat={openDraftConversation}
          onRename={(id, t) => void rename(id, t)}
          onDelete={(id) => void remove(id)}
          onTogglePin={(id, pinned) => void togglePin(id, pinned)}
          onOpenView={(v) => navigateTo({ view: v, activeId })}
          settingsMode={settingsMode}
          onExitSettings={leaveSettings}
          width={sidebarWidthForLayout}
          maxWidth={resizeLimit}
          hidden={sidebarCollapsedForLayout}
          overlay={drawer}
          onSearch={() => {
            setDrawerOpen(false);
            setPaletteOpen(true);
          }}
          onResize={(w) =>
            setSidebarWidth(Math.min(resizeLimit, Math.max(SIDEBAR_MIN, w)))
          }
          onResizeStart={() => setResizingSidebar(true)}
          onResizeEnd={() => setResizingSidebar(false)}
        />
      </div>

      <main
        ref={mainRef}
        inert={floating || detailLayout.single || undefined}
        className="codex-main relative flex min-h-0 flex-col overflow-hidden"
      >
        <div
          className="codex-chat-view flex min-h-0 flex-1 flex-col data-[hidden=true]:hidden"
          data-conversation-id={activeId}
          data-hidden={!smallWindow && view !== "chat"}
        >
          <ChatView
            key={activeId}
            drafts={drafts.current}
            conversationId={activeId}
            isDraft={chatIsDraft}
            drillDraft={draftDrill}
            isLearningAgentDraft={start?.kind === "learning_agent"}
            learningAgentDraft={activeDraftLearningAgent}
            mode={currentChatKind}
            recent={
              chatIsDraft
                ? latestConversation((c) => c.kind === "practice")
                : undefined
            }
            initialMasteryLesson={draftMasteryLesson}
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
            reveal={reveal?.conversationId === activeId ? reveal : null}
            onStartScene={startScene}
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

      {detailOpen && (
        <aside
          ref={detailRef}
          className="detail-panel"
          inert={floating || undefined}
          tabIndex={-1}
          aria-label={t("common.details")}
        >
          {!detailLayout.single && (
            /* biome-ignore lint/a11y/useSemanticElements: this is an adjustable splitter, not a static thematic break; focus and value semantics are intentional */
            <div
              className="detail-resizer"
              onPointerDown={startDetailResize}
              onKeyDown={resizeDetailWithKeyboard}
              role="separator"
              aria-label={t("sidebar.resizeTooltip")}
              aria-orientation="vertical"
              aria-valuemin={DETAIL_MIN_WIDTH}
              aria-valuemax={Math.round(detailMaxForLayout)}
              aria-valuenow={Math.round(detailLayout.panelWidth)}
              tabIndex={0}
              title={t("sidebar.resizeTooltip")}
            />
          )}
          <div ref={setDetailSlot} className="detail-slot" />
        </aside>
      )}
      <LookupDetail openSource={openSource} />
      <AnnotationIsland containerRef={shellRef} />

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
        onOpenScene={(scene) => {
          setScenePreview(scene);
          navigateTo({ view: "learning-gallery", activeId });
        }}
        onOpenView={(v) => navigateTo({ view: v, activeId })}
      />

      <KeyboardShortcutsDialog
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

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
