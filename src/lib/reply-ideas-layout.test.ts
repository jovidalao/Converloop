import { describe, expect, it } from "vitest";
import {
  replyIdeasPanelMaxWidth,
  resolveReplyIdeasPanelLayout,
} from "./reply-ideas-layout";

describe("resolveReplyIdeasPanelLayout", () => {
  it("opens beside the conversation and collapses the sidebar when needed", () => {
    expect(
      resolveReplyIdeasPanelLayout({
        viewportWidth: 720,
        sidebarCollapsed: false,
        sidebarWidth: 248,
        panelOpen: true,
        panelWidth: 400,
        panelEligible: true,
        smallWindow: false,
      }),
    ).toEqual({
      visible: true,
      sidebarCollapsed: true,
      panelWidth: 360,
    });
  });

  it("narrows a saved wide panel instead of refusing to open", () => {
    expect(
      resolveReplyIdeasPanelLayout({
        viewportWidth: 720,
        sidebarCollapsed: false,
        sidebarWidth: 248,
        panelOpen: true,
        panelWidth: 560,
        panelEligible: true,
        smallWindow: false,
      }),
    ).toEqual({
      visible: true,
      sidebarCollapsed: true,
      panelWidth: 360,
    });
  });

  it("reports the same reachable maximum used by keyboard and aria controls", () => {
    expect(
      replyIdeasPanelMaxWidth({
        viewportWidth: 720,
        sidebarCollapsed: true,
        sidebarWidth: 248,
      }),
    ).toBe(360);
    expect(
      replyIdeasPanelMaxWidth({
        viewportWidth: 1_400,
        sidebarCollapsed: false,
        sidebarWidth: 248,
      }),
    ).toBe(560);
  });

  it("stays hidden without a current hint or in small-window mode", () => {
    expect(
      resolveReplyIdeasPanelLayout({
        viewportWidth: 1200,
        sidebarCollapsed: false,
        sidebarWidth: 248,
        panelOpen: true,
        panelWidth: 400,
        panelEligible: false,
        smallWindow: false,
      }).visible,
    ).toBe(false);

    expect(
      resolveReplyIdeasPanelLayout({
        viewportWidth: 1200,
        sidebarCollapsed: false,
        sidebarWidth: 248,
        panelOpen: true,
        panelWidth: 400,
        panelEligible: true,
        smallWindow: true,
      }).visible,
    ).toBe(false);
  });
});
