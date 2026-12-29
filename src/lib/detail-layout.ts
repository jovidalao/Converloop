export const DETAIL_MIN_WIDTH = 320;
export const DETAIL_MAX_WIDTH = 560;
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 420;
export const SIDEBAR_DEFAULT = 232;
const CHAT_WITH_SIDEBAR = 560;
const CHAT_WITH_INSPECTOR = 544;

interface LayoutInput {
  viewportWidth: number;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
}

export interface DetailLayoutInput extends LayoutInput {
  panelOpen: boolean;
  panelWidth: number;
  smallWindow: boolean;
}

// Keep preferred widths independent from temporary constraints. A narrower
// window can borrow the sidebar's space without changing the saved layout.
export function sidebarLimit(viewportWidth: number) {
  return Math.max(
    SIDEBAR_MIN,
    Math.min(SIDEBAR_MAX, viewportWidth - CHAT_WITH_SIDEBAR),
  );
}

export function detailMaxWidth({
  viewportWidth,
  sidebarCollapsed,
  sidebarWidth,
}: LayoutInput): number | null {
  const available = viewportWidth - (sidebarCollapsed ? 0 : sidebarWidth);
  const max =
    available - (sidebarCollapsed ? CHAT_WITH_INSPECTOR : CHAT_WITH_SIDEBAR);
  return max >= DETAIL_MIN_WIDTH ? Math.min(DETAIL_MAX_WIDTH, max) : null;
}

export function resolveDetailLayout(input: DetailLayoutInput) {
  const {
    viewportWidth,
    sidebarWidth,
    panelOpen: visible,
    smallWindow,
  } = input;
  const preferred = Math.min(
    DETAIL_MAX_WIDTH,
    Math.max(
      DETAIL_MIN_WIDTH,
      Number.isFinite(input.panelWidth) ? input.panelWidth : DETAIL_MIN_WIDTH,
    ),
  );
  const maxWithSidebar = detailMaxWidth({
    ...input,
    sidebarCollapsed: false,
  });
  const maxWithoutSidebar = detailMaxWidth({
    ...input,
    sidebarCollapsed: true,
  });
  const overlay =
    viewportWidth < SIDEBAR_MIN + CHAT_WITH_SIDEBAR ||
    (visible &&
      (maxWithSidebar === null || sidebarWidth > sidebarLimit(viewportWidth)));
  const sidebarCollapsed = input.sidebarCollapsed || smallWindow || overlay;
  const max = sidebarCollapsed ? maxWithoutSidebar : maxWithSidebar;
  return {
    visible,
    sidebarCollapsed,
    overlay,
    // The small window has no room for a column, so details cover the chat.
    single: visible && (smallWindow || max === null),
    panelWidth: visible && max !== null ? Math.min(preferred, max) : preferred,
  };
}
