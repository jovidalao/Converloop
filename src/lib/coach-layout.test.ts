import { describe, expect, it } from "vitest";
import { resolveCoachPanelLayout } from "./coach-layout";

describe("resolveCoachPanelLayout", () => {
  it("opens the coach at the normal app minimum by collapsing the sidebar", () => {
    expect(
      resolveCoachPanelLayout({
        viewportWidth: 720,
        sidebarCollapsed: false,
        sidebarWidth: 248,
        coachOpen: true,
        coachWidth: 360,
        coachEligible: true,
        smallWindow: false,
      }),
    ).toEqual({
      visible: true,
      sidebarCollapsed: true,
      coachWidth: 360,
    });
  });

  it("narrows a previously saved wide coach panel instead of refusing to open", () => {
    expect(
      resolveCoachPanelLayout({
        viewportWidth: 720,
        sidebarCollapsed: false,
        sidebarWidth: 248,
        coachOpen: true,
        coachWidth: 560,
        coachEligible: true,
        smallWindow: false,
      }),
    ).toEqual({
      visible: true,
      sidebarCollapsed: true,
      coachWidth: 360,
    });
  });

  it("does not show the coach outside eligible full-size practice chat", () => {
    expect(
      resolveCoachPanelLayout({
        viewportWidth: 1200,
        sidebarCollapsed: false,
        sidebarWidth: 248,
        coachOpen: true,
        coachWidth: 360,
        coachEligible: false,
        smallWindow: false,
      }).visible,
    ).toBe(false);

    expect(
      resolveCoachPanelLayout({
        viewportWidth: 1200,
        sidebarCollapsed: false,
        sidebarWidth: 248,
        coachOpen: true,
        coachWidth: 360,
        coachEligible: true,
        smallWindow: true,
      }).visible,
    ).toBe(false);
  });
});
