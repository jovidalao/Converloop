export const COACH_PANEL_MIN_WIDTH = 300;
export const COACH_PANEL_MAX_WIDTH = 560;
export const CHAT_MIN_WIDTH_WITH_COACH = 360;

export interface CoachPanelLayoutInput {
  viewportWidth: number;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  coachOpen: boolean;
  coachWidth: number;
  coachEligible: boolean;
  smallWindow: boolean;
}

export interface CoachPanelLayout {
  visible: boolean;
  sidebarCollapsed: boolean;
  coachWidth: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export function resolveCoachPanelLayout({
  viewportWidth,
  sidebarCollapsed,
  sidebarWidth,
  coachOpen,
  coachWidth,
  coachEligible,
  smallWindow,
}: CoachPanelLayoutInput): CoachPanelLayout {
  const baseWidth = clamp(
    finiteOr(coachWidth, COACH_PANEL_MIN_WIDTH),
    COACH_PANEL_MIN_WIDTH,
    COACH_PANEL_MAX_WIDTH,
  );
  const hidden = {
    visible: false,
    sidebarCollapsed,
    coachWidth: baseWidth,
  };

  if (!coachOpen || !coachEligible || smallWindow) return hidden;

  const width = Math.max(0, finiteOr(viewportWidth, 0));
  const sideWidth = Math.max(0, finiteOr(sidebarWidth, 0));

  const tryLayout = (collapsed: boolean): CoachPanelLayout | null => {
    const available = width - (collapsed ? 0 : sideWidth);
    const maxCoachWidth = Math.min(
      COACH_PANEL_MAX_WIDTH,
      available - CHAT_MIN_WIDTH_WITH_COACH,
    );
    if (maxCoachWidth < COACH_PANEL_MIN_WIDTH) return null;
    return {
      visible: true,
      sidebarCollapsed: collapsed,
      coachWidth: clamp(baseWidth, COACH_PANEL_MIN_WIDTH, maxCoachWidth),
    };
  };

  return (
    tryLayout(sidebarCollapsed) ??
    (sidebarCollapsed ? null : tryLayout(true)) ??
    hidden
  );
}
