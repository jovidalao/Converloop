export const REPLY_IDEAS_PANEL_MIN_WIDTH = 320;
export const REPLY_IDEAS_PANEL_MAX_WIDTH = 560;
export const CHAT_MIN_WIDTH_WITH_REPLY_IDEAS = 360;

export interface ReplyIdeasPanelLayoutInput {
  viewportWidth: number;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  panelOpen: boolean;
  panelWidth: number;
  panelEligible: boolean;
  smallWindow: boolean;
}

export interface ReplyIdeasPanelLayout {
  visible: boolean;
  sidebarCollapsed: boolean;
  panelWidth: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export function replyIdeasPanelMaxWidth({
  viewportWidth,
  sidebarCollapsed,
  sidebarWidth,
}: Pick<
  ReplyIdeasPanelLayoutInput,
  "viewportWidth" | "sidebarCollapsed" | "sidebarWidth"
>): number | null {
  const width = Math.max(0, finiteOr(viewportWidth, 0));
  const sideWidth = Math.max(0, finiteOr(sidebarWidth, 0));
  const available = width - (sidebarCollapsed ? 0 : sideWidth);
  const maxPanelWidth = Math.min(
    REPLY_IDEAS_PANEL_MAX_WIDTH,
    available - CHAT_MIN_WIDTH_WITH_REPLY_IDEAS,
  );
  return maxPanelWidth < REPLY_IDEAS_PANEL_MIN_WIDTH ? null : maxPanelWidth;
}

export function resolveReplyIdeasPanelLayout({
  viewportWidth,
  sidebarCollapsed,
  sidebarWidth,
  panelOpen,
  panelWidth,
  panelEligible,
  smallWindow,
}: ReplyIdeasPanelLayoutInput): ReplyIdeasPanelLayout {
  const baseWidth = clamp(
    finiteOr(panelWidth, REPLY_IDEAS_PANEL_MIN_WIDTH),
    REPLY_IDEAS_PANEL_MIN_WIDTH,
    REPLY_IDEAS_PANEL_MAX_WIDTH,
  );
  const hidden = {
    visible: false,
    sidebarCollapsed,
    panelWidth: baseWidth,
  };

  if (!panelOpen || !panelEligible || smallWindow) return hidden;

  const width = Math.max(0, finiteOr(viewportWidth, 0));
  const sideWidth = Math.max(0, finiteOr(sidebarWidth, 0));

  const tryLayout = (collapsed: boolean): ReplyIdeasPanelLayout | null => {
    const maxPanelWidth = replyIdeasPanelMaxWidth({
      viewportWidth: width,
      sidebarCollapsed: collapsed,
      sidebarWidth: sideWidth,
    });
    if (maxPanelWidth === null) return null;
    return {
      visible: true,
      sidebarCollapsed: collapsed,
      panelWidth: clamp(baseWidth, REPLY_IDEAS_PANEL_MIN_WIDTH, maxPanelWidth),
    };
  };

  return (
    tryLayout(sidebarCollapsed) ??
    (sidebarCollapsed ? null : tryLayout(true)) ??
    hidden
  );
}
