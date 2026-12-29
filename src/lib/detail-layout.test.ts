import { describe, expect, it } from "vitest";
import {
  detailMaxWidth,
  resolveDetailLayout,
  sidebarLimit,
} from "./detail-layout";

const base = {
  viewportWidth: 1180,
  sidebarCollapsed: false,
  sidebarWidth: 232,
  panelOpen: true,
  panelWidth: 336,
  smallWindow: false,
};
describe("desktop pane layout", () => {
  it("keeps the three columns in the default window", () => {
    expect(resolveDetailLayout(base)).toEqual({
      visible: true,
      sidebarCollapsed: false,
      overlay: false,
      single: false,
      panelWidth: 336,
    });
  });
  it("temporarily yields navigation and recovers the preferred width", () => {
    const input = { ...base, viewportWidth: 974, panelWidth: 560 };
    expect(resolveDetailLayout(input)).toMatchObject({
      sidebarCollapsed: true,
      overlay: true,
      single: false,
      panelWidth: 430,
    });
    expect(
      resolveDetailLayout({ ...input, panelOpen: false }).sidebarCollapsed,
    ).toBe(false);
    expect(
      resolveDetailLayout({ ...input, viewportWidth: 1400 }).panelWidth,
    ).toBe(560);
    expect(
      resolveDetailLayout({
        ...input,
        panelOpen: false,
        sidebarCollapsed: true,
      }).sidebarCollapsed,
    ).toBe(true);
  });
  it("uses a single reading surface below 864 without dropping the request", () => {
    for (const width of [720, 780, 863]) {
      expect(
        resolveDetailLayout({ ...base, viewportWidth: width }),
      ).toMatchObject({
        visible: true,
        sidebarCollapsed: true,
        overlay: true,
        single: true,
      });
    }
    expect(resolveDetailLayout({ ...base, viewportWidth: 864 })).toMatchObject({
      visible: true,
      sidebarCollapsed: true,
      single: false,
      panelWidth: 320,
    });
  });
  it("keeps a narrow main window usable with no inspector", () => {
    expect(
      resolveDetailLayout({
        ...base,
        viewportWidth: 720,
        panelOpen: false,
      }),
    ).toMatchObject({ visible: false, overlay: true, sidebarCollapsed: true });
    expect([720, 820, 1440].map(sidebarLimit)).toEqual([200, 260, 420]);
  });
  it("respects the keyboard separator limits and available width", () => {
    expect(
      detailMaxWidth({
        ...base,
        viewportWidth: 720,
        sidebarCollapsed: true,
      }),
    ).toBeNull();
    expect(detailMaxWidth({ ...base, viewportWidth: 1400 })).toBe(560);
    for (let width = 720; width <= 1660; width += 10) {
      for (const sidebarWidth of [200, 232, 420]) {
        const l = resolveDetailLayout({
          ...base,
          viewportWidth: width,
          sidebarWidth,
          panelWidth: 720,
        });
        if (!l.single)
          expect(
            width - l.panelWidth - (l.sidebarCollapsed ? 0 : sidebarWidth),
          ).toBeGreaterThanOrEqual(l.sidebarCollapsed ? 544 : 560);
      }
    }
  });
  it("covers the chat in the small window instead of being unavailable", () => {
    expect(resolveDetailLayout({ ...base, smallWindow: true })).toMatchObject({
      visible: true,
      single: true,
      sidebarCollapsed: true,
    });
    expect(
      resolveDetailLayout({ ...base, smallWindow: true, panelOpen: false }),
    ).toMatchObject({ visible: false, single: false });
  });
});
